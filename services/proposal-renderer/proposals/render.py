"""HTML -> PDF for one proposal version.

Jinja2 renders the print template with autoescaping on (every string in the
context came from a human, so it is text, never markup), and WeasyPrint lays
it out as A4. Two PDFs come out of every generation: the clean final, and a
preview with a DRAFT watermark on every page for the approver to read. Only
the final ever becomes downloadable, and only once approved.

WeasyPrint is imported lazily so the rest of the backend starts without its
system libraries (pango, harfbuzz) and tests can skip cleanly where they are
missing.
"""
from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from .compute import build_context
from .schemas import CompanyProfile, LocationConfig, ProposalInputs

TEMPLATES = Path(__file__).resolve().parent / "templates"

_env = Environment(
    loader=FileSystemLoader(str(TEMPLATES)),
    autoescape=select_autoescape(default=True, default_for_string=True),
    trim_blocks=True,
    lstrip_blocks=True,
)

ALLOWED_IMAGE_MIME = {"image/png", "image/jpeg", "image/webp"}


class RendererUnavailable(RuntimeError):
    """WeasyPrint (or its native libraries) is not importable here."""


def data_uri(content: bytes | None, mime: str | None) -> str | None:
    if not content or mime not in ALLOWED_IMAGE_MIME:
        return None
    return f"data:{mime};base64,{base64.b64encode(content).decode('ascii')}"


def client_size_class(name: str) -> str:
    """Long client names step down so the cover title never collides with the
    subtitle below it."""
    n = len(name)
    if n <= 30:
        return "s36"
    if n <= 56:
        return "s28"
    if n <= 90:
        return "s22"
    return "s18"


def render_html(ctx: dict) -> str:
    return _env.get_template("proposal.html").render(**ctx)


def _private_fetcher(url, **kwargs):
    from weasyprint import default_url_fetcher
    if not url.startswith(("data:image/png;", "data:image/jpeg;", "data:image/webp;")):
        raise ValueError("External resources are disabled")
    return default_url_fetcher(url, **kwargs)


def render_pdf(html: str) -> tuple[bytes, int]:
    try:
        from weasyprint import HTML  # noqa: WPS433 (lazy: needs native libs)
    except Exception as exc:  # pragma: no cover - depends on the host
        raise RendererUnavailable(str(exc)) from exc
    document = HTML(string=html, url_fetcher=_private_fetcher).render()
    return document.write_pdf(), len(document.pages)


@dataclass(frozen=True)
class Rendered:
    html: str
    final_pdf: bytes
    preview_pdf: bytes
    sha256: str
    page_count: int


def render_proposal(
    *,
    company: CompanyProfile,
    location_name: str,
    location: LocationConfig,
    inputs: ProposalInputs,
    ref_no: str,
    logo: bytes | None = None,
    logo_mime: str | None = None,
    map_image: bytes | None = None,
    map_mime: str | None = None,
) -> Rendered:
    common = dict(
        company=company,
        location_name=location_name,
        location=location,
        inputs=inputs,
        ref_no=ref_no,
        logo_src=data_uri(logo, logo_mime),
        map_src=data_uri(map_image, map_mime),
    )
    final_ctx = build_context(**common, watermark=False)
    final_ctx["cover"]["client_size"] = client_size_class(inputs.client_name)
    html = render_html(final_ctx)
    final_pdf, pages = render_pdf(html)

    preview_ctx = build_context(**common, watermark=True)
    preview_ctx["cover"]["client_size"] = final_ctx["cover"]["client_size"]
    preview_pdf, _ = render_pdf(render_html(preview_ctx))

    return Rendered(
        html=html,
        final_pdf=final_pdf,
        preview_pdf=preview_pdf,
        sha256=hashlib.sha256(final_pdf).hexdigest(),
        page_count=pages,
    )
