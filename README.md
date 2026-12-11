# CiaoBella

A warm, mobile-first web app for learning Italian in short daily sessions.

- Level (A1–B2) and focus onboarding
- Daily phrase with EN/NL translation, nuance notes and it-IT audio (normal/slow)
- Translation check, word-order game, generated verb conjugation drills
- Review queue for missed items, quiet daily streak
- Shown questions, progress and verbs stored in SQLite

## Run

Requires the .NET 10 SDK.

```
dotnet run -c Release
```

Then open http://localhost:5080 (or run `start.cmd` on Windows).
Opening `wwwroot/index.html` directly also works in offline mode (progress kept in the browser).

Verb forms are generated from conjugation rules plus listed irregulars; verify against
[Reverso Coniugazione](https://coniugazione.reverso.net/coniugazione-italiano.html).
