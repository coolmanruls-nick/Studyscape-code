$root = $PSScriptRoot
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
Copy-Item (Join-Path $root 'Studyscape.html') (Join-Path $dist 'index.html') -Force
Copy-Item (Join-Path $root 'app.js'), (Join-Path $root 'styles.css') $dist -Force
Write-Host 'Copied Studyscape into the dist'
