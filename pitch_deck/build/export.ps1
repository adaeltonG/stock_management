# Run after build-deck.js, on Windows with PowerPoint installed:
#   powershell -ExecutionPolicy Bypass -File export.ps1
# Writes Stock-Manager-pitch.pdf beside the deck. Share the PDF with anyone who might open
# the deck without Segoe UI (on a Mac, for example); PowerPoint does not embed that font.
$ErrorActionPreference = "Stop"
$deck = (Resolve-Path (Join-Path $PSScriptRoot "..\Stock-Manager-pitch.pptx")).Path
$pdf = [IO.Path]::ChangeExtension($deck, ".pdf")

$pp = New-Object -ComObject PowerPoint.Application
$alreadyOpen = $pp.Presentations.Count
$p = $pp.Presentations.Open($deck, -1, 0, 0)  # read-only, no window
try {
	$p.SaveAs($pdf, 32)                          # 32 = PDF
} finally {
	$p.Close()
	if ($alreadyOpen -eq 0 -and $pp.Presentations.Count -eq 0) { $pp.Quit() }
}
Get-Item $deck, $pdf | ForEach-Object { "{0}  {1:N1} MB" -f $_.Name, ($_.Length / 1MB) }
