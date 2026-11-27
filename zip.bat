@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "archive=tdahouse-labs-source.zip"
set "temporary=tdahouse-labs-source.zip.tmp"

git archive --format=zip --prefix=tdahouse-labs/ --output="%temporary%" HEAD -- app-public src cli migrations tests docs config/example.php README.md SPECIFICATIONS.md AGENTS.md .gitignore zip.bat
if errorlevel 1 goto failure
move /y "%temporary%" "%archive%" >nul
if errorlevel 1 goto failure
echo Archive created: "%CD%\%archive%"
popd
exit /b 0

:failure
if exist "%temporary%" del "%temporary%"
echo Could not create the source archive. Check that Git is installed and the project has a commit. 1>&2
popd
exit /b 1
