@echo off
cd /d "%~dp0"
echo Running Demo 1: CSV/Excel Cleaner...
uv run python demo1_csv_excel_cleaner.py
echo.
echo Running Demo 2: PDF Invoice Extractor...
uv run python demo2_pdf_invoice_extractor.py
echo.
echo Running Demo 3: Weekly Executive Report with Chart...
uv run python demo3_weekly_report_automator.py
echo.
echo All demos finished! Check the outputs folder.
pause
