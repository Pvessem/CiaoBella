@echo off
cd /d "%~dp0"
echo CiaoBella running at http://localhost:5080  (Ctrl+C to stop)
start "" http://localhost:5080
dotnet run -c Release
