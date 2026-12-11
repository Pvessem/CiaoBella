using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5080");
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);
var app = builder.Build();

app.UseExceptionHandler(errApp => errApp.Run(async ctx =>
{
    ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
    ctx.Response.ContentType = "application/json";
    await ctx.Response.WriteAsync("{\"error\":\"Internal server error\"}");
}));
app.UseResponseCompression();

var cs = "Data Source=" + Path.Combine(app.Environment.ContentRootPath, "ciaobella.db");

SqliteConnection Open()
{
    var c = new SqliteConnection(cs);
    c.Open();
    return c;
}

long Scalar(SqliteConnection c, string sql)
{
    using var cmd = c.CreateCommand();
    cmd.CommandText = sql;
    return Convert.ToInt64(cmd.ExecuteScalar() ?? 0);
}

void Exec(SqliteConnection c, string sql, params (string, object?)[] ps)
{
    using var cmd = c.CreateCommand();
    cmd.CommandText = sql;
    foreach (var (k, v) in ps) cmd.Parameters.AddWithValue(k, v ?? DBNull.Value);
    cmd.ExecuteNonQuery();
}

// JSON documents keep verbs and phrases easy to extend without schema changes.
string Docs(string table)
{
    using var c = Open();
    using var cmd = c.CreateCommand();
    cmd.CommandText = $"SELECT doc FROM {table} ORDER BY rowid";
    using var r = cmd.ExecuteReader();
    var list = new List<string>();
    while (r.Read()) list.Add(r.GetString(0));
    return "[" + string.Join(",", list) + "]";
}

using (var c = Open())
{
    Exec(c, "PRAGMA journal_mode=WAL");
    Exec(c, "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    Exec(c, "CREATE TABLE IF NOT EXISTS verbs (inf TEXT PRIMARY KEY, doc TEXT NOT NULL)");
    Exec(c, "CREATE TABLE IF NOT EXISTS phrases (id INTEGER PRIMARY KEY, doc TEXT NOT NULL)");
    Exec(c, @"CREATE TABLE IF NOT EXISTS shown (
        key TEXT PRIMARY KEY, kind TEXT NOT NULL, first_shown TEXT NOT NULL,
        last_shown TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1, wrong INTEGER NOT NULL DEFAULT 0)");
}

var verbRx = new Regex("^[a-zàèéìòù]+(are|ere|ire|rre)$");

void UpsertVerb(SqliteConnection c, JsonNode n)
{
    var inf = (n["inf"]?.GetValue<string>() ?? "").Trim().ToLowerInvariant();
    if (!verbRx.IsMatch(inf)) throw new ArgumentException($"Invalid infinitive: {inf}");
    n["inf"] = inf;
    Exec(c, "INSERT OR REPLACE INTO verbs (inf, doc) VALUES ($i, $d)", ("$i", inf), ("$d", n.ToJsonString()));
}

void UpsertPhrase(SqliteConnection c, JsonNode n)
{
    if (string.IsNullOrWhiteSpace(n["it"]?.GetValue<string>())) throw new ArgumentException("Phrase needs 'it'");
    long id = n["id"] is JsonNode idn ? idn.GetValue<long>() : Scalar(c, "SELECT COALESCE(MAX(id),0)+1 FROM phrases");
    n["id"] = id;
    Exec(c, "INSERT OR REPLACE INTO phrases (id, doc) VALUES ($i, $d)", ("$i", id), ("$d", n.ToJsonString()));
}

static IEnumerable<JsonNode> Items(JsonNode? body) =>
    body is JsonArray a ? a.Where(x => x != null).Select(x => x!) : body != null ? new[] { body } : Array.Empty<JsonNode>();

IResult Json(string s) => Results.Content(s, "application/json");

app.MapGet("/api/state", () =>
{
    using var c = Open();
    using var cmd = c.CreateCommand();
    cmd.CommandText = "SELECT value FROM kv WHERE key='state'";
    return Json(cmd.ExecuteScalar() as string ?? "null");
});

app.MapPut("/api/state", async (HttpRequest req) =>
{
    using var sr = new StreamReader(req.Body);
    var body = await sr.ReadToEndAsync();
    JsonNode.Parse(body); // validate
    using var c = Open();
    Exec(c, "INSERT OR REPLACE INTO kv (key, value) VALUES ('state', $v)", ("$v", body));
    return Results.NoContent();
});

app.MapGet("/api/verbs", () => Json(Docs("verbs")));
app.MapGet("/api/phrases", () => Json(Docs("phrases")));

app.MapPost("/api/verbs", async (HttpRequest req) =>
{
    try
    {
        var items = Items(await JsonNode.ParseAsync(req.Body)).ToList();
        using var c = Open();
        foreach (var n in items) UpsertVerb(c, n);
        return Results.Ok(new { saved = items.Count });
    }
    catch (Exception e) { return Results.BadRequest(new { error = e.Message }); }
});

app.MapDelete("/api/verbs/{inf}", (string inf) =>
{
    using var c = Open();
    Exec(c, "DELETE FROM verbs WHERE inf=$i", ("$i", inf));
    return Results.NoContent();
});

app.MapPost("/api/phrases", async (HttpRequest req) =>
{
    try
    {
        var items = Items(await JsonNode.ParseAsync(req.Body)).ToList();
        using var c = Open();
        foreach (var n in items) UpsertPhrase(c, n);
        return Results.Ok(new { saved = items.Count });
    }
    catch (Exception e) { return Results.BadRequest(new { error = e.Message }); }
});

// Starter content is only inserted into empty tables.
app.MapPost("/api/seed", async (HttpRequest req) =>
{
    try
    {
        var body = await JsonNode.ParseAsync(req.Body);
        using var c = Open();
        if (Scalar(c, "SELECT COUNT(*) FROM verbs") == 0) foreach (var n in Items(body?["verbs"])) UpsertVerb(c, n);
        if (Scalar(c, "SELECT COUNT(*) FROM phrases") == 0) foreach (var n in Items(body?["phrases"])) UpsertPhrase(c, n);
        return Results.NoContent();
    }
    catch (Exception e) { return Results.BadRequest(new { error = e.Message }); }
});

app.MapGet("/api/shown", () =>
{
    using var c = Open();
    using var cmd = c.CreateCommand();
    cmd.CommandText = "SELECT key, kind, last_shown, times, wrong FROM shown";
    using var r = cmd.ExecuteReader();
    var arr = new JsonArray();
    while (r.Read())
        arr.Add(new JsonObject { ["key"] = r.GetString(0), ["kind"] = r.GetString(1), ["last"] = r.GetString(2), ["times"] = r.GetInt32(3), ["wrong"] = r.GetInt32(4) });
    return Json(arr.ToJsonString());
});

app.MapPost("/api/shown", async (HttpRequest req) =>
{
    var n = await JsonNode.ParseAsync(req.Body);
    var key = n?["key"]?.GetValue<string>();
    var kind = n?["kind"]?.GetValue<string>() ?? "other";
    var ok = n?["ok"]?.GetValue<bool>() ?? true;
    if (string.IsNullOrEmpty(key) || key.Length > 120) return Results.BadRequest();
    var now = DateTime.UtcNow.ToString("o");
    using var c = Open();
    Exec(c, @"INSERT INTO shown (key, kind, first_shown, last_shown, times, wrong) VALUES ($k, $kind, $n, $n, 1, $w)
              ON CONFLICT(key) DO UPDATE SET last_shown=$n, times=times+1, wrong=wrong+$w",
        ("$k", key), ("$kind", kind), ("$n", now), ("$w", ok ? 0 : 1));
    return Results.NoContent();
});

app.MapDelete("/api/shown", () =>
{
    using var c = Open();
    Exec(c, "DELETE FROM shown");
    return Results.NoContent();
});

// Read-only summary derived from the existing tables, for charts.
app.MapGet("/api/stats", () =>
{
    using var c = Open();
    var byKind = new JsonObject();
    var perDay = new JsonObject();
    long total = 0, wrong = 0;
    using (var cmd = c.CreateCommand())
    {
        cmd.CommandText = "SELECT kind, COUNT(*), COALESCE(SUM(times),0), COALESCE(SUM(wrong),0) FROM shown GROUP BY kind ORDER BY kind";
        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            byKind[r.GetString(0)] = new JsonObject { ["items"] = r.GetInt64(1), ["times"] = r.GetInt64(2), ["wrong"] = r.GetInt64(3) };
            total += r.GetInt64(2);
            wrong += r.GetInt64(3);
        }
    }
    using (var cmd = c.CreateCommand())
    {
        cmd.CommandText = "SELECT substr(last_shown,1,10), COUNT(*) FROM shown GROUP BY 1 ORDER BY 1";
        using var r = cmd.ExecuteReader();
        while (r.Read()) perDay[r.GetString(0)] = r.GetInt64(1);
    }
    var top = new JsonArray();
    using (var cmd = c.CreateCommand())
    {
        cmd.CommandText = "SELECT key, kind, times, wrong FROM shown WHERE wrong > 0 ORDER BY wrong DESC, times DESC, key LIMIT 10";
        using var r = cmd.ExecuteReader();
        while (r.Read())
            top.Add(new JsonObject { ["key"] = r.GetString(0), ["kind"] = r.GetString(1), ["times"] = r.GetInt32(2), ["wrong"] = r.GetInt32(3) });
    }
    return Json(new JsonObject
    {
        ["verbs"] = Scalar(c, "SELECT COUNT(*) FROM verbs"),
        ["phrases"] = Scalar(c, "SELECT COUNT(*) FROM phrases"),
        ["shownItems"] = Scalar(c, "SELECT COUNT(*) FROM shown"),
        ["totalShown"] = total,
        ["totalWrong"] = wrong,
        ["byKind"] = byKind,
        ["itemsPerLastShownDay"] = perDay,
        ["mostWrong"] = top
    }.ToJsonString());
});

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // no-cache = always revalidate via ETag, so index.html, the service worker and
    // unversioned app files update immediately; only the icon is cached outright.
    OnPrepareResponse = ctx =>
    {
        var name = ctx.File.Name.ToLowerInvariant();
        ctx.Context.Response.Headers.CacheControl =
            name.EndsWith(".svg") || name.EndsWith(".png") || name.EndsWith(".ico")
                ? "public, max-age=86400"
                : "no-cache";
    }
});

app.Run();
