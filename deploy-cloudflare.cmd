@echo off
setlocal
cd /d "%~dp0"
echo Agent Mailroom - deploy a dedicated Cloudflare Worker and D1.
echo This will not modify DNS or Email Routing.
node setup.mjs deploy
if errorlevel 1 echo Deployment stopped. Review the message above.
pause
