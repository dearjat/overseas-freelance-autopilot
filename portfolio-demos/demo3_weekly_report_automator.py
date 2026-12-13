"""
Demo 3: Automated Weekly Executive Excel Report with Formulas & Bar Chart
Reads raw daily regional sales CSVs and generates an executive-ready workbook
containing live Excel formulas and an embedded revenue chart.
"""

from pathlib import Path
import pandas as pd
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

BASE_DIR = Path(__file__).parent
SALES_DIR = BASE_DIR / "sample_inputs" / "demo3_daily_sales"
OUT_DIR = BASE_DIR / "outputs"


def create_sample_sales() -> None:
    SALES_DIR.mkdir(parents=True, exist_ok=True)
    data = """Date,Region,Product,Units,Revenue_USD
2026-11-16,North America,Pro Plan,18,1782
2026-11-16,Europe,Pro Plan,12,1188
2026-11-17,North America,Starter Plan,25,725
2026-11-17,Asia-Pacific,Pro Plan,15,1485
2026-11-18,Europe,Enterprise,3,2970
2026-11-19,North America,Enterprise,4,3960
2026-11-20,Asia-Pacific,Starter Plan,22,638
2026-11-20,Latin America,Pro Plan,9,891
"""
    (SALES_DIR / "week47_raw_sales.csv").write_text(data, encoding="utf-8")


def run_demo() -> Path:
    create_sample_sales()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    raw_df = pd.read_csv(SALES_DIR / "week47_raw_sales.csv")
    regional = (
        raw_df.groupby("Region", as_index=False)
        .agg(Total_Units=("Units", "sum"), Total_Revenue_USD=("Revenue_USD", "sum"))
        .sort_values("Total_Revenue_USD", ascending=False)
    )

    out_path = OUT_DIR / "demo3_weekly_executive_report.xlsx"
    with pd.ExcelWriter(out_path, engine="openpyxl") as writer:
        regional.to_excel(writer, sheet_name="Executive_Summary", index=False)
        raw_df.to_excel(writer, sheet_name="Raw_Sales_Data", index=False)

        ws = writer.book["Executive_Summary"]
        header_fill = PatternFill("solid", fgColor="1F4E78")
        header_font = Font(color="FFFFFF", bold=True)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        last_row = ws.max_row
        total_row = last_row + 1
        ws[f"A{total_row}"] = "TOTAL"
        ws[f"A{total_row}"].font = Font(bold=True)
        ws[f"B{total_row}"] = f"=SUM(B2:B{last_row})"
        ws[f"B{total_row}"].font = Font(bold=True)
        ws[f"C{total_row}"] = f"=SUM(C2:C{last_row})"
        ws[f"C{total_row}"].font = Font(bold=True)

        for r in range(2, total_row + 1):
            ws[f"C{r}"].number_format = "$#,##0.00"

        # Add native Excel BarChart
        chart = BarChart()
        chart.type = "col"
        chart.title = "Weekly Revenue by Region (USD)"
        chart.y_axis.title = "Revenue (USD)"
        chart.x_axis.title = "Region"
        data_ref = Reference(ws, min_col=3, min_row=1, max_row=last_row)
        cats_ref = Reference(ws, min_col=1, min_row=2, max_row=last_row)
        chart.add_data(data_ref, titles_from_data=True)
        chart.set_categories(cats_ref)
        chart.legend = None
        chart.width = 16
        chart.height = 10
        ws.add_chart(chart, "E2")

        for col_idx, col_cells in enumerate(ws.columns, start=1):
            max_len = max(len(str(c.value or "")) for c in col_cells)
            ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 4, 28)

    print(f"[Demo 3] Built executive report with chart -> Total ${raw_df['Revenue_USD'].sum():,.2f}")
    print(f"[Demo 3] Saved: {out_path}")
    return out_path


if __name__ == "__main__":
    run_demo()
