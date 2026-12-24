# Stock Manager pitch deck

- `Stock-Manager-pitch.pptx`: the deck, with speaker notes on every slide. It uses Segoe UI, so present it from Windows PowerPoint or PowerPoint for the web.
- `Stock-Manager-pitch.pdf`: the same deck as a PDF, for sending and for Macs.

## What the slides show

- The app screens use demonstration data from a local demo database, not live data. Each screen slide says so.
- The invoice in the delivery screens is a real supplier invoice with the customer's details blurred.
- The figures on "Already live at The Tower" are real, taken from the live system on 23 December 2026.
- Forecasting and budgets are on the roadmap slide as planned work; they are not in the live system yet.

## Rebuilding

Needs Node.js, and PowerPoint for the PDF.

```
cd pitch_deck/build
npm install
node build-deck.js                                   # writes ../Stock-Manager-pitch.pptx
powershell -ExecutionPolicy Bypass -File export.ps1  # writes ../Stock-Manager-pitch.pdf
```

The slide text, figures and notes are all in `build/build-deck.js`. The screens are in `build/assets/screens`. Framed screens and backgrounds are cached in `build/.cache`; delete that folder after replacing a screen.
