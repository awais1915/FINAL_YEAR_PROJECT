"""Seed SAMPLE internship opportunities for demos.  Run: python -m app.seed_samples   (after migrations)

Every organisation and vacancy here is FICTIONAL and is labelled as sample data. They are NOT real vacancies.
Idempotent (safe to run twice). Refuses to run in production. Remove with: python -m app.seed_samples --remove
"""
import sys

from sqlalchemy import delete, select

from app.ai.synthetic_data import OPPORTUNITIES
from app.core.config import settings
from app.db import SessionLocal
from app.domain.opportunities import normalize_name, normalize_title
from app.models import Opportunity, Organisation

SOURCE = "sample"
NOTE = "SAMPLE DATA: fictional vacancy for demonstration only. Not a real opportunity."
CITIES = ["Islamabad", "Rawalpindi", "Lahore", "Karachi"]
MODES = ["hybrid", "remote", "onsite"]


def main(remove: bool = False) -> None:
    if settings.env == "production":
        raise SystemExit("Refusing to seed sample data in production.")
    with SessionLocal() as db:
        if remove:
            ids = db.scalars(select(Opportunity.id).where(Opportunity.source_name == SOURCE)).all()
            db.execute(delete(Opportunity).where(Opportunity.source_name == SOURCE))
            db.execute(delete(Organisation).where(Organisation.source_type == "sample"))
            db.commit()
            print(f"Removed {len(ids)} sample opportunities.")
            return
        created = 0
        for i, o in enumerate(OPPORTUNITIES):
            org_name = f"Sample Organisation {i % 5 + 1} (Demo)"
            key = normalize_name(org_name)
            org = db.scalar(select(Organisation).where(Organisation.normalized_name == key))
            if org is None:
                org = Organisation(name=org_name, normalized_name=key, city=CITIES[i % len(CITIES)], country="Pakistan",
                                   industry="Software (sample)", description=NOTE, source_type="sample")
                db.add(org)
                db.flush()
            nt = normalize_title(o["title"])
            if db.scalar(select(Opportunity.id).where(Opportunity.organisation_id == org.id, Opportunity.normalized_title == nt)):
                continue
            db.add(Opportunity(
                organisation_id=org.id, title=o["title"], normalized_title=nt, description=f"{o['description']}\n\n{NOTE}",
                required_skills=o["required_skills"], preferred_skills=o["preferred_skills"], domain=o["domain"],
                work_mode=MODES[i % len(MODES)], duration_weeks=8, duration_status="verified", duration_source="coordinator",
                duration_basis="Sample record (clearly labelled as sample data)", location=org.city, application_method=("internal" if i % 3 == 0 else "external"),
                application_url=(None if i % 3 == 0 else "https://example.org/sample-not-a-real-vacancy"), status="published", source_name=SOURCE))
            created += 1
        db.commit()
        print(f"Sample opportunities created: {created} (already present: {len(OPPORTUNITIES) - created}).")


if __name__ == "__main__":
    main(remove="--remove" in sys.argv)
