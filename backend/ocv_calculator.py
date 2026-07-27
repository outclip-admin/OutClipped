import math
from typing import Dict, Any
from pydantic import BaseModel, Field


class OCVMetricsInput(BaseModel):
    views: int = Field(default=0, ge=0, description="Total video views count")
    likes: int = Field(default=0, ge=0, description="Total video likes count")
    comments: int = Field(default=0, ge=0, description="Total video comments count")


class OCVMetricsOutput(BaseModel):
    views: int
    likes: int
    comments: int
    engagement_rate: float
    engagement_multiplier: float
    total_ocv: float
    projected_earning_inr: int


def calculate_ocv_metrics(views: int, likes: int, comments: int) -> dict:
    """
    Computes Outclip OCV (Outclip Engagement Value) metrics and projected INR earnings.

    Formula:
      - Public Engagement Rate (%) = ((likes + comments) / views) * 100
      - Engagement Multiplier Tiers:
          * < 0.5%      => 0.80x
          * 0.5% - 1.0% => 1.00x
          * 1.1% - 2.5% => 1.15x
          * 2.6% - 5.0% => 1.30x
          * > 5.0%      => 1.50x
      - Retention Multiplier Default = 1.00x
      - OCV Formula = views * 1.00 * engagement_multiplier
      - Money Mapping: 10 OCV = ₹1 (Projected Earning = floor(OCV / 10))
    """
    inp = OCVMetricsInput(views=max(0, views or 0), likes=max(0, likes or 0), comments=max(0, comments or 0))
    v, l, c = inp.views, inp.likes, inp.comments

    if v == 0:
        engagement_rate = 0.0
    else:
        raw_rate = ((l + c) / float(v)) * 100.0
        # Dynamic Safeguard: For clips with < 50 views, cap engagement rate at 5.0% to prevent high engagement rates on small view counts from skewing calculations
        if v < 50:
            engagement_rate = min(raw_rate, 5.0)
        else:
            engagement_rate = raw_rate

    if engagement_rate < 0.5:
        multiplier = 0.80
    elif engagement_rate <= 1.0:
        multiplier = 1.00
    elif engagement_rate <= 2.5:
        multiplier = 1.15
    elif engagement_rate <= 5.0:
        multiplier = 1.30
    else:
        multiplier = 1.50

    total_ocv = float(v) * 1.00 * multiplier
    projected_earning = math.floor(total_ocv / 10.0)

    res = OCVMetricsOutput(
        views=v,
        likes=l,
        comments=c,
        engagement_rate=round(engagement_rate, 4),
        engagement_multiplier=multiplier,
        total_ocv=round(total_ocv, 2),
        projected_earning_inr=int(projected_earning),
    )
    return res.model_dump()
