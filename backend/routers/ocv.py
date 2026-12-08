# backend/routers/ocv.py
from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from deps import compute_elo, compute_tier
from ocv_calculator import calculate_ocv_metrics

router = APIRouter(tags=["campaigns"])


def _tier(ocv: float) -> str:
    return compute_tier(ocv)


def _elo(ocv: float) -> int:
    return compute_elo(ocv)


class OCVPreviewIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    views: int = 0
    likes: int = 0
    comments: int = 0


@router.post("/ocv/calculate")
async def preview_ocv_calculation(payload: OCVPreviewIn):
    return calculate_ocv_metrics(
        views=max(0, int(payload.views or 0)),
        likes=max(0, int(payload.likes or 0)),
        comments=max(0, int(payload.comments or 0)),
        shares=0,
    )
