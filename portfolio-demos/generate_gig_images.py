"""
Generates 3 high-converting Fiverr Gig gallery images (1280x769, Fiverr's recommended ratio)
using Pillow from our real Python automation portfolio demos.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).parent / "gig_images"
W, H = 1280, 769


def get_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/calibrib.ttf",
        ]
        if bold
        else [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/calibri.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_rounded_rect(draw, xy, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def build_cover_1_hero():
    img = Image.new("RGB", (W, H), "#0B132B")
    draw = ImageDraw.Draw(img)

    # Subtle accent panels
    draw_rounded_rect(draw, (48, 48, W - 48, H - 48), 28, fill="#111C3A", outline="#1E3A5F", width=2)
    draw_rounded_rect(draw, (82, 84, 415, 134), 25, fill="#059669")
    draw.text((104, 95), "FREE 10-ROW SAMPLE PREVIEW", font=get_font(20, True), fill="#FFFFFF")

    # Main headline
    draw.text((82, 168), "PYTHON AUTOMATION", font=get_font(62, True), fill="#38BDF8")
    draw.text((82, 242), "EXCEL, CSV & PDF DATA", font=get_font(58, True), fill="#FFFFFF")

    draw.text(
        (82, 330),
        "Turn 3 hours of messy manual spreadsheet & PDF work into a 3-second script.",
        font=get_font(26, False),
        fill="#CBD5E1",
    )

    # 3 feature cards
    cards = [
        ("Clean & Merge", "Fix dates, duplicates,\ncurrency & messy CSVs", "#0284C7"),
        ("PDF to Excel", "Batch extract invoices,\nreceipts & tables", "#7C3AED"),
        ("1-Click Reports", "Formatted Excel with\nSUM formulas & charts", "#059669"),
    ]
    start_x = 82
    card_w = 348
    gap = 36
    for i, (title, desc, accent) in enumerate(cards):
        x0 = start_x + i * (card_w + gap)
        x1 = x0 + card_w
        draw_rounded_rect(draw, (x0, 410, x1, 615), 20, fill="#1B2848", outline=accent, width=3)
        draw_rounded_rect(draw, (x0 + 24, 434, x0 + 84, 444), 5, fill=accent)
        draw.text((x0 + 24, 460), title, font=get_font(30, True), fill="#FFFFFF")
        draw.text((x0 + 24, 512), desc, font=get_font(22, False), fill="#CBD5E1", spacing=8)

    # Footer trust bar
    draw.text(
        (82, 654),
        "Fast 24-48h Delivery   |   Clean Python + README   |   100% Async Text Communication",
        font=get_font(22, True),
        fill="#94A3B8",
    )

    path = OUT_DIR / "01_gig_hero_cover.png"
    img.save(path)
    return path


def build_cover_2_before_after():
    img = Image.new("RGB", (W, H), "#0F172A")
    draw = ImageDraw.Draw(img)

    draw.text((64, 42), "BEFORE & AFTER: MESSY CSVs -> CLEAN MASTER EXCEL", font=get_font(36, True), fill="#FFFFFF")
    draw.text((64, 92), "Real output from Python/pandas multi-supplier cleaning & deduplication pipeline", font=get_font(22), fill="#94A3B8")

    # Left: BEFORE
    draw_rounded_rect(draw, (64, 150, 608, 680), 20, fill="#1E1B24", outline="#EF4444", width=3)
    draw_rounded_rect(draw, (88, 174, 270, 218), 10, fill="#DC2626")
    draw.text((108, 184), "BEFORE (Messy)", font=get_font(20, True), fill="#FFFFFF")

    messy_lines = [
        "supplier_north.csv / west.csv / east.csv",
        "",
        'ORD-1001, 2026/11/02 ,  alice , "$1,250.50", paid',
        "ORD-1002, 11-05-2026 ,Bob Smith, USD 890.00,Paid",
        "ORD-1002, 11-05-2026 ,Bob Smith, USD 890.00,Paid  <-- DUP!",
        "ORD-1003, Nov 8 2026 , charlie , [MISSING EMAIL], $420",
        "ORD-1004, 2026-11-10 ,Diana, 2100.75 , PAID",
        "ORD-1004, 2026-11-10 ,Diana, 2100.75 , PAID       <-- DUP!",
        "",
        "Problems:",
        "x  5 different date formats",
        "x  Broken currency strings ($ / USD / commas)",
        "x  Duplicate orders across supplier files",
        "x  Missing emails buried in rows",
    ]
    y = 240
    for line in messy_lines:
        color = "#FCA5A5" if line.startswith("x") or "DUP!" in line else "#E2E8F0"
        draw.text((88, y), line, font=get_font(17, line.startswith("Problems")), fill=color)
        y += 28

    # Arrow
    draw.text((624, 385), "->", font=get_font(42, True), fill="#38BDF8")

    # Right: AFTER
    draw_rounded_rect(draw, (672, 150, 1216, 680), 20, fill="#0F2421", outline="#10B981", width=3)
    draw_rounded_rect(draw, (696, 174, 910, 218), 10, fill="#059669")
    draw.text((714, 184), "AFTER (Automated)", font=get_font(20, True), fill="#FFFFFF")

    # Clean table preview
    draw_rounded_rect(draw, (696, 240, 1192, 282), 6, fill="#1F4E78")
    draw.text((710, 250), "Order_ID   Date        Customer      Amount    Status", font=get_font(17, True), fill="#FFFFFF")

    clean_rows = [
        "ORD-1001   2026-11-02  Alice J.      $1,250.50  Paid",
        "ORD-1002   2026-11-05  Bob Smith       $890.00  Paid",
        "ORD-1003   2026-11-08  Charlie B.      $420.00  Pending",
        "ORD-1004   2026-11-10  Diana P.      $2,100.75  Paid",
        "ORD-1006   2026-11-15  Fiona G.      $1,540.20  Paid",
        "ORD-1008   2026-11-21  Hannah A.     $1,299.99  Pending",
    ]
    y = 294
    for i, r in enumerate(clean_rows):
        bg = "#132E2B" if i % 2 == 0 else "#183935"
        draw.rectangle((696, y - 4, 1192, y + 26), fill=bg)
        draw.text((710, y), r, font=get_font(17), fill="#ECFDF5")
        y += 32

    checks = [
        "+  3 tabs: Summary + Clean_Orders + Audit_Log",
        "+  All dates standardized to YYYY-MM-DD",
        "+  Duplicates auto-removed & logged",
        "+  Missing emails flagged automatically",
        "+  Runs in < 1 second via 1-click script",
    ]
    y = 505
    for c in checks:
        draw.text((700, y), c, font=get_font(19, True), fill="#6EE7B7")
        y += 32

    path = OUT_DIR / "02_before_after_cleaning.png"
    img.save(path)
    return path


def build_cover_3_pdf_charts():
    img = Image.new("RGB", (W, H), "#0F172A")
    draw = ImageDraw.Draw(img)

    draw.text((64, 42), "PDF INVOICE EXTRACTION & EXECUTIVE EXCEL REPORTS", font=get_font(36, True), fill="#FFFFFF")
    draw.text((64, 92), "Batch extract structured PDF tables + auto-generate live SUM formulas & charts", font=get_font(22), fill="#94A3B8")

    # Left card: PDF -> Excel
    draw_rounded_rect(draw, (64, 155, 620, 685), 22, fill="#1E293B", outline="#8B5CF6", width=3)
    draw.text((92, 182), "Batch PDF Invoices -> Excel", font=get_font(28, True), fill="#C4B5FD")
    pdf_items = [
        "Input:  10 to 500+ PDF invoices / receipts",
        "Tool:   pdfplumber + openpyxl",
        "",
        "Auto-Extracted Fields:",
        "  • Invoice Number & Date",
        "  • Vendor / Supplier Name",
        "  • Subtotal, Tax & Total Due",
        "  • Live =SUM() Grand Total Row",
        "",
        "Sample Result (3 PDFs):",
        "  INV-2026-101  CloudScale      $297.00",
        "  INV-2026-102  PixelCraft      $570.00",
        "  INV-2026-103  SwiftShip       $315.00",
        "  GRAND TOTAL                  $1,182.00",
    ]
    y = 235
    for line in pdf_items:
        bold = "GRAND TOTAL" in line or line.startswith("Auto-") or line.startswith("Sample")
        color = "#A7F3D0" if "GRAND TOTAL" in line else "#E2E8F0"
        draw.text((92, y), line, font=get_font(19, bold), fill=color)
        y += 30

    # Right card: Executive Report + Bar Chart illustration
    draw_rounded_rect(draw, (660, 155, 1216, 685), 22, fill="#1E293B", outline="#38BDF8", width=3)
    draw.text((688, 182), "Automated Weekly Excel Charts", font=get_font(28, True), fill="#7DD3FC")
    draw.text((688, 226), "Native Excel BarChart + Live Formulas (No manual copy-paste)", font=get_font(18), fill="#CBD5E1")

    # Draw clean visual bar chart
    bars = [
        ("North America", 6467, "#38BDF8"),
        ("Europe", 4158, "#818CF8"),
        ("Asia-Pacific", 2123, "#34D399"),
        ("Latin America", 891, "#FBBF24"),
    ]
    chart_x0, chart_y0, chart_x1, chart_y1 = 690, 275, 1186, 540
    draw_rounded_rect(draw, (chart_x0, chart_y0, chart_x1, chart_y1), 14, fill="#0F172A", outline="#334155", width=2)
    max_val = 6500
    bar_y = 305
    for label, val, color in bars:
        draw.text((710, bar_y + 6), label, font=get_font(18, True), fill="#E2E8F0")
        bar_w = int((val / max_val) * 240)
        draw_rounded_rect(draw, (860, bar_y + 4, 860 + bar_w, bar_y + 34), 6, fill=color)
        draw.text((870 + bar_w, bar_y + 6), f"${val:,}", font=get_font(17, True), fill=color)
        bar_y += 54

    draw.text((688, 566), "Includes:", font=get_font(20, True), fill="#FFFFFF")
    draw.text((688, 598), "• Reusable Python script + double-click .bat launcher", font=get_font(18), fill="#CBD5E1")
    draw.text((688, 630), "• Step-by-step README for non-technical team members", font=get_font(18), fill="#CBD5E1")

    path = OUT_DIR / "03_pdf_and_charts_showcase.png"
    img.save(path)
    return path


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    p1 = build_cover_1_hero()
    p2 = build_cover_2_before_after()
    p3 = build_cover_3_pdf_charts()
    print("Generated Fiverr Gig Gallery Images:")
    for p in (p1, p2, p3):
        print(f" - {p}")


if __name__ == "__main__":
    main()
