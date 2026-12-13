"""
Demo 2: Batch PDF Invoice Extractor -> Structured Accounting Excel
Generates 3 sample PDF invoices, extracts Invoice #, Date, Vendor, Subtotal,
Tax, and Total using pdfplumber, and outputs a clean accounting workbook.
"""

from pathlib import Path
import re
from fpdf import FPDF
import pdfplumber
import pandas as pd
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

BASE_DIR = Path(__file__).parent
PDF_DIR = BASE_DIR / "sample_inputs" / "demo2_pdf_invoices"
OUT_DIR = BASE_DIR / "outputs"


SAMPLE_INVOICES = [
    {
        "filename": "invoice_2026_101.pdf",
        "vendor": "CloudScale Hosting LLC",
        "invoice_no": "INV-2026-101",
        "date": "2026-11-03",
        "items": [("Dedicated Server Plan", 1, 240.00), ("Automated Backups", 1, 35.00)],
        "tax_rate": 0.08,
    },
    {
        "filename": "invoice_2026_102.pdf",
        "vendor": "PixelCraft Design Studio",
        "invoice_no": "INV-2026-102",
        "date": "2026-11-11",
        "items": [("Landing Page UI Pack", 1, 450.00), ("Brand Icon Set", 1, 120.00)],
        "tax_rate": 0.00,
    },
    {
        "filename": "invoice_2026_103.pdf",
        "vendor": "SwiftShip Logistics Inc.",
        "invoice_no": "INV-2026-103",
        "date": "2026-11-19",
        "items": [("Express Freight Batch A", 3, 85.00), ("Customs Handling Fee", 1, 45.00)],
        "tax_rate": 0.05,
    },
]


def generate_sample_pdfs() -> None:
    PDF_DIR.mkdir(parents=True, exist_ok=True)
    for inv in SAMPLE_INVOICES:
        pdf = FPDF()
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 18)
        pdf.cell(0, 12, "INVOICE", ln=True)
        pdf.set_font("Helvetica", "", 11)
        pdf.cell(0, 7, f"Vendor: {inv['vendor']}", ln=True)
        pdf.cell(0, 7, f"Invoice Number: {inv['invoice_no']}", ln=True)
        pdf.cell(0, 7, f"Invoice Date: {inv['date']}", ln=True)
        pdf.ln(6)

        pdf.set_font("Helvetica", "B", 11)
        pdf.cell(100, 8, "Description", border=1)
        pdf.cell(25, 8, "Qty", border=1, align="C")
        pdf.cell(35, 8, "Unit Price", border=1, align="R")
        pdf.cell(30, 8, "Line Total", border=1, align="R", ln=True)

        pdf.set_font("Helvetica", "", 11)
        subtotal = 0.0
        for desc, qty, price in inv["items"]:
            line_total = qty * price
            subtotal += line_total
            pdf.cell(100, 8, desc, border=1)
            pdf.cell(25, 8, str(qty), border=1, align="C")
            pdf.cell(35, 8, f"${price:,.2f}", border=1, align="R")
            pdf.cell(30, 8, f"${line_total:,.2f}", border=1, align="R", ln=True)

        tax = round(subtotal * inv["tax_rate"], 2)
        total = round(subtotal + tax, 2)
        pdf.ln(6)
        pdf.cell(0, 7, f"Subtotal: ${subtotal:,.2f}", ln=True)
        pdf.cell(0, 7, f"Tax: ${tax:,.2f}", ln=True)
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 9, f"Total Due: ${total:,.2f}", ln=True)

        pdf.output(str(PDF_DIR / inv["filename"]))


def extract_field(pattern: str, text: str) -> str:
    match = re.search(pattern, text, re.MULTILINE)
    return match.group(1).strip() if match else ""


def to_float(val: str) -> float:
    cleaned = re.sub(r"[^0-9.]", "", val)
    return float(cleaned) if cleaned else 0.0


def run_demo() -> Path:
    generate_sample_pdfs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    rows = []
    for pdf_path in sorted(PDF_DIR.glob("*.pdf")):
        with pdfplumber.open(pdf_path) as pdf:
            full_text = "\n".join(page.extract_text() or "" for page in pdf.pages)

        rows.append(
            {
                "Source_PDF": pdf_path.name,
                "Invoice_Number": extract_field(r"Invoice Number:\s*(.+)", full_text),
                "Invoice_Date": extract_field(r"Invoice Date:\s*(.+)", full_text),
                "Vendor": extract_field(r"Vendor:\s*(.+)", full_text),
                "Subtotal_USD": to_float(extract_field(r"Subtotal:\s*\$?([0-9,\.]+)", full_text)),
                "Tax_USD": to_float(extract_field(r"Tax:\s*\$?([0-9,\.]+)", full_text)),
                "Total_Due_USD": to_float(extract_field(r"Total Due:\s*\$?([0-9,\.]+)", full_text)),
            }
        )

    df = pd.DataFrame(rows)
    out_path = OUT_DIR / "demo2_extracted_invoices.xlsx"

    with pd.ExcelWriter(out_path, engine="openpyxl") as writer:
        df.to_excel(writer, sheet_name="Extracted_Invoices", index=False)
        ws = writer.book["Extracted_Invoices"]

        header_fill = PatternFill("solid", fgColor="1F4E78")
        header_font = Font(color="FFFFFF", bold=True)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        last_data_row = ws.max_row
        total_row = last_data_row + 1
        ws[f"D{total_row}"] = "GRAND TOTAL"
        ws[f"D{total_row}"].font = Font(bold=True)
        for col in ("E", "F", "G"):
            for r in range(2, last_data_row + 1):
                ws[f"{col}{r}"].number_format = "$#,##0.00"
            ws[f"{col}{total_row}"] = f"=SUM({col}2:{col}{last_data_row})"
            ws[f"{col}{total_row}"].font = Font(bold=True)
            ws[f"{col}{total_row}"].number_format = "$#,##0.00"

        for col_idx, col_cells in enumerate(ws.columns, start=1):
            max_len = max(len(str(c.value or "")) for c in col_cells)
            ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 4, 34)
        ws.freeze_panes = "A2"

    print(f"[Demo 2] Extracted {len(df)} PDF invoices -> Total ${df['Total_Due_USD'].sum():,.2f}")
    print(f"[Demo 2] Saved: {out_path}")
    return out_path


if __name__ == "__main__":
    run_demo()
