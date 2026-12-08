import React, { useEffect, useState, useRef } from "react";
import { TH } from "./profileUtils";

export const SubmissionHeatmap = ({ clips = [], theme = "light", t = TH.light, weeklySubmissions, weeklyGoal, nearestDeadline }) => {
  const [hoveredCell, setHoveredCell] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [clips]);

  const dates = React.useMemo(() => {
    const arr = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(today.getDate() - 364);
    const day = start.getDay();
    start.setDate(start.getDate() - day);

    const cur = new Date(start);
    const end = new Date(today);
    end.setHours(1, 0, 0, 0);
    while (cur <= end) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return arr;
  }, []);

  const weeks = React.useMemo(() => {
    const ws = [];
    for (let i = 0; i < dates.length; i += 7) {
      ws.push(dates.slice(i, i + 7));
    }
    return ws;
  }, [dates]);

  const submissionsMap = React.useMemo(() => {
    const map = {};
    (clips || []).forEach(c => {
      if (!c.submitted_at && !c.created_at) return;
      const dateStr = new Date(c.submitted_at || c.created_at).toDateString();
      map[dateStr] = (map[dateStr] || 0) + 1;
    });
    return map;
  }, [clips]);

  const totalClipsLastYear = React.useMemo(() => {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return (clips || []).filter(c => {
      const d = new Date(c.submitted_at || c.created_at);
      return d >= oneYearAgo;
    }).length;
  }, [clips]);

  const monthLabels = React.useMemo(() => {
    const labels = [];
    let prevMonth = -1;
    weeks.forEach((week, wIdx) => {
      const firstDay = week[0];
      if (firstDay) {
        const curMonth = firstDay.getMonth();
        if (curMonth !== prevMonth) {
          labels.push({
            text: firstDay.toLocaleDateString("en-US", { month: "short" }),
            index: wIdx
          });
          prevMonth = curMonth;
        }
      }
    });
    return labels;
  }, [weeks]);

  const streaks = React.useMemo(() => {
    if (!clips || clips.length === 0) return { current: 0, longest: 0 };
    const submissionDates = new Set(
      clips
        .map(c => c.submitted_at || c.created_at)
        .filter(Boolean)
        .map(d => new Date(d).toDateString())
    );

    let currentStreak = 0;
    let longestStreak = 0;

    const todayStr = new Date().toDateString();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toDateString();

    let checkDate = new Date();
    if (!submissionDates.has(todayStr) && !submissionDates.has(yesterdayStr)) {
      currentStreak = 0;
    } else {
      if (!submissionDates.has(todayStr)) {
        checkDate = yesterday;
      }
      while (submissionDates.has(checkDate.toDateString())) {
        currentStreak++;
        checkDate.setDate(checkDate.getDate() - 1);
      }
    }

    const sortedDates = Array.from(submissionDates)
      .map(d => new Date(d))
      .sort((a, b) => a - b);

    let tempStreak = 0;
    let prevTime = null;
    sortedDates.forEach(date => {
      const dCopy = new Date(date);
      dCopy.setHours(0, 0, 0, 0);
      if (prevTime === null) {
        tempStreak = 1;
      } else {
        const prevCopy = new Date(prevTime);
        prevCopy.setHours(0, 0, 0, 0);
        const diffDays = Math.round((dCopy - prevCopy) / (1000 * 60 * 60 * 24));
        if (diffDays === 1) {
          tempStreak++;
        } else if (diffDays > 1) {
          if (tempStreak > longestStreak) longestStreak = tempStreak;
          tempStreak = 1;
        }
      }
      prevTime = date;
    });
    if (tempStreak > longestStreak) longestStreak = tempStreak;

    return { current: currentStreak, longest: Math.max(longestStreak, currentStreak) };
  }, [clips]);

  const getContributionLevel = (count) => {
    return count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4;
  };

  const LEVEL_CLASSES = {
    0: "bg-[#161b22] border border-[#21262d]/40",
    1: "bg-[#0e4429] border border-[#0e4429]",
    2: "bg-[#006d32] border border-[#006d32]",
    3: "bg-[#26a641] border border-[#26a641]",
    4: "bg-[#39d353] border border-[#39d353] shadow-[0_0_6px_rgba(57,211,83,0.35)]",
  };

  const LEVEL_HEX = {
    0: "#161b22",
    1: "#0e4429",
    2: "#006d32",
    3: "#26a641",
    4: "#39d353",
  };

  const getColorClass = (count) => {
    const level = getContributionLevel(count);
    return LEVEL_CLASSES[level];
  };

  const getColorHex = (count) => {
    const level = getContributionLevel(count);
    return LEVEL_HEX[level];
  };

  return (
    <div className={`${t.card} relative overflow-hidden select-none`} data-testid="submission-heatmap">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display font-black text-sm text-black">Submission Activity</h3>
          <p className="font-mono text-[9px] text-gray-500">
            {totalClipsLastYear} clips in the last 12 months
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-cyan-500/10 text-cyan-600 border border-cyan-500/20 font-bold whitespace-nowrap">
            🔥 {streaks.current} Day{streaks.current === 1 ? "" : "s"} Streak
          </span>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-600 border border-purple-500/20 whitespace-nowrap">
            Max: {streaks.longest}d
          </span>
        </div>
      </div>

      <div className="relative pt-4 pb-2">
        <div ref={scrollRef} className="overflow-x-auto overflow-y-hidden pr-2 flex flex-col relative" style={{ minHeight: "115px" }}>

          <div className="relative h-4 mb-1 text-[9px] font-mono text-gray-500" style={{ width: `${weeks.length * 13 + 30}px` }}>
            {monthLabels.map(l => (
              <span
                key={l.index}
                className="absolute"
                style={{ left: `${l.index * 13 + 30}px` }}
              >
                {l.text}
              </span>
            ))}
          </div>

          <div className="flex items-start gap-1" style={{ width: `${weeks.length * 13 + 30}px` }}>
            <div className="flex flex-col text-[8px] font-mono text-gray-500 select-none w-[24px] pr-1.5 pt-[13px] gap-[15px] shrink-0 text-right leading-none">
              <span>Mon</span>
              <span>Wed</span>
              <span>Fri</span>
            </div>

            <div className="flex gap-[3px]">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-[3px]">
                  {week.map((date, dIdx) => {
                    const count = submissionsMap[date.toDateString()] || 0;
                    return (
                      <div
                        key={dIdx}
                        className={`w-[10px] h-[10px] rounded-[2px] transition-colors cursor-pointer shrink-0 ${getColorClass(count)}`}
                        style={{ backgroundColor: getColorHex(count) }}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const containerRect = e.currentTarget.parentElement.parentElement.parentElement.parentElement.getBoundingClientRect();
                          setHoveredCell({
                            dateStr: date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
                            count,
                            x: rect.left - containerRect.left + rect.width / 2,
                            y: rect.top - containerRect.top - 8
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {hoveredCell && (
          <div
            className="absolute z-50 bg-black text-white text-[9px] px-2 py-1 rounded shadow-md border border-zinc-800 pointer-events-none transform -translate-x-1/2 -translate-y-full font-mono whitespace-nowrap"
            style={{ left: hoveredCell.x, top: hoveredCell.y }}
          >
            {hoveredCell.count === 0 ? "No submissions" : `${hoveredCell.count} clip${hoveredCell.count === 1 ? "" : "s"} submitted`} on {hoveredCell.dateStr}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-2.5">
        <div className="flex items-center gap-3 text-[10px] font-mono text-gray-500 flex-wrap">
          <span>Goal: <strong className="text-[#39d353]">{weeklySubmissions}/{weeklyGoal}</strong></span>
          <span className="text-purple-600">· {nearestDeadline}</span>
        </div>

        <div className="flex items-center gap-1.5 text-[9px] font-mono text-gray-500 shrink-0">
          <span>Less</span>
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#161b22] border border-[#21262d]/40" style={{ backgroundColor: "#161b22" }} />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#0e4429] border border-[#0e4429]" style={{ backgroundColor: "#0e4429" }} />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#006d32] border border-[#006d32]" style={{ backgroundColor: "#006d32" }} />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#26a641] border border-[#26a641]" style={{ backgroundColor: "#26a641" }} />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#39d353] border border-[#39d353]" style={{ backgroundColor: "#39d353" }} />
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

export const ContributionHeatmap = SubmissionHeatmap;
export default SubmissionHeatmap;
