# Publishes a new version of the Studyscape desktop app.
#   .\release.ps1          -> bumps the last number (1.0.0 -> 1.0.1)
#   .\release.ps1 1.2.0    -> uses that exact version
# It sets the version, commits it, tags it and pushes. GitHub then builds the installer (about 10 minutes)
# and every installed copy of Studyscape offers the update the next time it opens.
param([string]$Version)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# your app changes must already be committed, or they won't be in the release
$dirty = git status --porcelain -- Studyscape.html app.js styles.css src-tauri
if ($dirty) {
  Write-Host "You have changes that aren't committed yet:" -ForegroundColor Yellow
  $dirty | ForEach-Object { Write-Host "  $_" }
  Write-Host 'Commit (and push) them first, then run this again.'
  exit 1
}

$conf = 'src-tauri\tauri.conf.json'
$text = [IO.File]::ReadAllText((Resolve-Path $conf))
if ($text -notmatch '"version":\s*"(\d+)\.(\d+)\.(\d+)"') { throw "Couldn't find the version in $conf" }
$current = "$($Matches[1]).$($Matches[2]).$($Matches[3])"
if (-not $Version) { $Version = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)" }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.2.3 (got '$Version')" }
if ([version]$Version -le [version]$current) { throw "New version $Version must be higher than the current $current" }

$re = [regex]'"version":\s*"\d+\.\d+\.\d+"'
$text = $re.Replace($text, "`"version`": `"$Version`"", 1)
[IO.File]::WriteAllText((Resolve-Path $conf), $text)

git add $conf
git commit -m "Release v$Version"
git tag "v$Version"
git push
git push origin "v$Version"
Write-Host ""
Write-Host "Released v$Version ($current -> $Version)." -ForegroundColor Green
Write-Host 'GitHub is building it now: https://github.com/coolmanruls-nick/Studyscape-code/actions'
Write-Host 'When it finishes (about 10 min), Studyscape offers the update the next time you open it.'
