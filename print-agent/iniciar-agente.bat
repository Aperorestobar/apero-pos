@echo off
chcp 65001 >nul
title Apero POS - Agente de impresion
cd /d "%~dp0"
:inicio
node agent.js
echo.
echo El agente se detuvo. Se reinicia en 10 segundos...
ping -n 11 127.0.0.1 >nul
goto inicio
