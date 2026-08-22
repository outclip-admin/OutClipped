import math
from typing import Dict, Any
from pydantic import BaseModel, Field


class OCVMetricsInput(BaseModel):
    views: int = Field(default=0, ge=0, description="Total video views count")
    likes: int = Field(default=0, ge=0, description="Total video likes count")
    comments: int = Field(default=0, ge=0, description="Total video comments count")
    shares: int = Field(default=0, ge=0, description="Total video shares count")


class OCVMetricsOutput(BaseModel):
    views: int
    likes: int
    comments: int
    shares: int
    engagement_rate: float
    engagement_multiplier: float
    base_payout: float
    total_ocv: float
    projected_earning_inr: float


def calculate_base_payout(views: int) -> float:
    """
    Calculates the base payout (in INR) based on view count tiers:
      - views <= 1000: views * 0.02
      - 1001 to 100000: (1000 * 0.02) + ((views - 1000) * 0.10)
      - > 100000: 9920 + 0.04 * excess + 0.06 * 800000 * ln(1 + excess / 800000)
    """
    v = max(0, views or 0)
    if v <= 1000:
        return float(v) * 0.02
    elif v <= 100000:
        return 20.0 + (float(v) - 1000.0) * 0.10
    else:
        excess = float(v) - 100000.0
        return 9920.0 + (0.04 * excess) + (0.06 * 800000.0 * math.log(1.0 + excess / 800000.0))


def get_engagement_multiplier(engagement_rate: float) -> float:
    """
    Returns engagement multiplier based on engagement rate (%):
      - < 0.5%      => 0.85
      - 0.5% - <1%  => 0.90
      - 1% - <2%    => 0.95
      - 2% - <4%    => 1.00
      - 4% - <5.5%  => 1.05
      - 5.5% - <7%  => 1.10
      - >= 7%       => 1.15
    """
    if engagement_rate < 0.5:
        return 0.85
    elif engagement_rate < 1.0:
        return 0.90
    elif engagement_rate < 2.0:
        return 0.95
    elif engagement_rate < 4.0:
        return 1.00
    elif engagement_rate < 5.5:
        return 1.05
    elif engagement_rate < 7.0:
        return 1.10
    else:
        return 1.15


def calculate_ocv_metrics(views: int, likes: int, comments: int, shares: int = 0) -> dict:
    """
    Computes OutClipped OCV metrics and final INR earnings based on the updated spec.

    Formulas:
      - Base Payout: Tiers up to 1k, 100k, and >100k (with log diminishing returns)
      - Engagement Rate (%) = ((likes + comments + shares) / views) * 100
      - Engagement Multipliers: 0.85x to 1.15x
      - Final Payout = Base Payout * Engagement Multiplier
    """
    inp = OCVMetricsInput(
        views=max(0, views or 0),
        likes=max(0, likes or 0),
        comments=max(0, comments or 0),
        shares=max(0, shares or 0),
    )
    v, l, c, s = inp.views, inp.likes, inp.comments, inp.shares

    base_payout = calculate_base_payout(v)

    if v == 0:
        engagement_rate = 0.0
    else:
        engagement_rate = ((l + c + s) / float(v)) * 100.0

    multiplier = get_engagement_multiplier(engagement_rate)
    final_payout = base_payout * multiplier
    total_ocv = round(final_payout, 2)
    projected_earning = total_ocv  # keep two‑decimal monetary value

    res = OCVMetricsOutput(
        views=v,
        likes=l,
        comments=c,
        shares=s,
        engagement_rate=round(engagement_rate, 4),
        engagement_multiplier=multiplier,
        base_payout=round(base_payout, 2),
        total_ocv=total_ocv,
        projected_earning_inr=projected_earning,
    )
    return res.model_dump()

