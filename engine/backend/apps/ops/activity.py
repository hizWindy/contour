"""Ops' part of a person's Activity page in Admin (PLAN-V35 T4-2): the jobs the person added and
the stages they changed, from the job history (`ops.job_changes`).

They show on the "Sent" tab, the tab for what a person did that others see. A job the daily job
made has no person, so it is on nobody's page.
"""

import uuid
from typing import Final

from sqlalchemy import Text, case, cast, literal, select

from apps.ops.rules import STAGE_LABELS
from apps.ops.tables import Job, JobChange
from core.activity import ActivityPart, Rows

STATES: Final = {"ops_job_added": "Job added", "ops_stage_changed": "Job stage changed"}


def _label(column: object) -> object:
    """A stage's words on screen, in SQL."""
    return case(dict(STAGE_LABELS), value=column, else_="")


def changes(user_id: uuid.UUID) -> Rows:
    stage = JobChange.field == "stage"
    return (
        select(
            cast(JobChange.id, Text).label("id"),
            JobChange.changed_at.label("at"),
            Job.client_name.label("what"),
            case(
                (
                    stage,
                    _label(JobChange.from_value) + literal(" to ") + _label(JobChange.to_value),
                ),
                else_=_label(JobChange.to_value),
            ).label("detail"),
            case((stage, "ops_stage_changed"), else_="ops_job_added").label("state"),
        )
        .join(Job, Job.id == JobChange.job_id)
        .where(JobChange.changed_by == user_id, JobChange.field.in_(("created", "stage")))
    )


ACTIVITY: Final = (ActivityPart(tab="sent", rows=changes, states=STATES),)
