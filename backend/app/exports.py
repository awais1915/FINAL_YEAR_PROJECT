"""Small Excel builder shared by downloads that need more than one sheet or a title block (e.g. meeting attendance)."""
from __future__ import annotations

import io
import re
from datetime import date, datetime
from decimal import Decimal

from fastapi.responses import Response

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def safe_cell(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "Yes" if v else "No"
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    s = str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s   # formula-injection guard


def filename(stem: str, ext: str = "xlsx") -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9 ._-]+", " ", stem)).strip()[:120] + "." + ext


def workbook_response(sheets: list[dict], name: str) -> Response:
    """sheets: [{"title", "header": [...], "rows": [[...]], "preamble": [(label, value)], "fills": {row_index: "RRGGBB"}}]"""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    wb.remove(wb.active)
    for sh in sheets:
        ws = wb.create_sheet(sh["title"][:31])
        r = 1
        for label, value in sh.get("preamble", []):
            ws.cell(r, 1, label).font = Font(bold=True)
            ws.cell(r, 2, safe_cell(value))
            r += 1
        if sh.get("preamble"):
            r += 1
        head_row = r
        for c, h in enumerate(sh["header"], start=1):
            cell = ws.cell(r, c, h)
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="1E40AF")
            cell.alignment = Alignment(vertical="center", wrap_text=True)
        for i, row in enumerate(sh["rows"]):
            r += 1
            for c, v in enumerate(row, start=1):
                ws.cell(r, c, safe_cell(v)).alignment = Alignment(vertical="top", wrap_text=isinstance(v, str) and len(v) > 40)
            fill = sh.get("fills", {}).get(i)
            if fill:
                for c in range(1, len(row) + 1):
                    ws.cell(r, c).fill = PatternFill("solid", fgColor=fill)
        for c, h in enumerate(sh["header"], start=1):
            width = max([len(str(h))] + [len(str(safe_cell(row[c - 1]))) for row in sh["rows"][:500]] or [10])
            ws.column_dimensions[ws.cell(head_row, c).column_letter].width = min(max(10, width + 2), 60)
        ws.freeze_panes = ws.cell(head_row + 1, 1)
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type=XLSX, headers={"Content-Disposition": f'attachment; filename="{name}"',
                                                              "Access-Control-Expose-Headers": "Content-Disposition"})
