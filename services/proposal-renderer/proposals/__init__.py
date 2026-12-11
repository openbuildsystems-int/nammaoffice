"""Proposal Generator: template-driven commercial proposals with approval.

Three kinds of data meet here and are deliberately kept apart:

- org settings (company profile, default terms), edited by org admins;
- per-location facts (address, amenities, UPS and other facilities,
  parking), maintained once and inherited by every proposal for that site;
- per-deal inputs a sales rep keys in.

Everything the PDF prints is one of those three or is computed from them in
``compute.py``. Nothing is typed twice, and a generated version is immutable:
changing anything means generating a new version, which voids any approval.
"""
