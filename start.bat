@echo off
echo Starting GeoRisk Full-Stack Web GIS Server...
start "" http://127.0.0.1:8000
where python >nul 2>nul
if %errorlevel%==0 (
    python run.py
) else (
    "C:\Users\NAGARJUN J T NAIK\AppData\Local\Python\pythoncore-3.15-64\python.exe" run.py
)
pause
