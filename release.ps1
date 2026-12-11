# Publishes a new version of the Studyscape desktop app.
#   .\release.ps1          -> bumps the last number (1.0.0 -> 1.0.1)
#   .\release.ps1 1.2.0    -> uses that exact version
# It sets the version, commits it, tags it and pushes. GitHub then builds the installer (about 10 minutes)
# and every installed copy of Studyscape offers the update the next time it opens.
param([string]$Version)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# your app changes must already be committed, or they won't be in the release
$dirty = git status --porcelain -- Studyscape.html app.js styles.css src-tauri CHANGELOG.md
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

# every release needs patch notes: a "## vX.Y.Z" section at the top of CHANGELOG.md
$log = [IO.File]::ReadAllText((Resolve-Path 'CHANGELOG.md'))
if ($log -notmatch "(?m)^## v$([regex]::Escape($Version))\b") {
  Write-Host "CHANGELOG.md has no patch notes for v$Version yet." -ForegroundColor Yellow
  Write-Host "Add a section like this at the top (under the intro), commit it, then run this again:"
  Write-Host ""
  Write-Host "  ## v$Version · $(Get-Date -Format 'MMM d, yyyy')"
  Write-Host "  - What changed, in plain words"
  exit 1
}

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
