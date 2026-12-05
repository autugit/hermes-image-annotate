"""Image Annotate — agent half.

The feature lives in ``desktop/plugin.js``. This module only registers the
bundled skill that teaches the model how to read the numbered legend.
"""

from __future__ import annotations

from pathlib import Path

__all__ = ["register"]


def register(ctx) -> None:
    """Register bundled skills (no tools, hooks or middleware)."""
    skills_dir = Path(__file__).parent / "skills"

    if not skills_dir.is_dir():
        return

    register_skill = getattr(ctx, "register_skill", None)

    if register_skill is None:
        return

    for child in sorted(skills_dir.iterdir()):
        skill_md = child / "SKILL.md"

        if child.is_dir() and skill_md.exists():
            register_skill(child.name, skill_md)