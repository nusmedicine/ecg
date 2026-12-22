# Render the book outside Dropbox and serve it locally.
#
# Dropbox locks files while Quarto is cleaning up after a render, which makes
# `quarto preview` crash in this folder. This script copies the sources to a
# temp folder, renders there, and serves the result at http://localhost:4322.
# Run it again after editing to refresh. Press Ctrl+C to stop the server.

$src = $PSScriptRoot
$dst = Join-Path $env:TEMP 'ecg-tutor-build'

robocopy $src $dst *.qmd *.yml *.css *.js *.glb LICENSE /S /XD _book .quarto .claude site_libs /NFL /NDL /NJH /NJS | Out-Null

Push-Location $dst
quarto render
$ok = $?
Pop-Location
if (-not $ok) { Write-Error 'quarto render failed'; exit 1 }

Write-Host "Serving at http://localhost:4322 (Ctrl+C to stop)"
python -m http.server 4322 --bind 127.0.0.1 --directory (Join-Path $dst '_book')
