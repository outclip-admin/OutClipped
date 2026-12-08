import { useEffect, useState, useRef, useCallback } from "react";
import {
  getMyFullProfile, getProfileByUsername, getProfileById, getDashboard, listClips
} from "@/lib/api";

export function usePublicProfileData({ username, id }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const timer5000 = useRef(null);

  const load = useCallback((forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setErr(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    const fetchPromise = id
      ? getProfileById(id, { forceRefresh })
      : getProfileByUsername(username, { forceRefresh });

    fetchPromise
      .then(async (profileData) => {
        if (profileData) {
          try {
            const clipsData = await listClips({ editor_id: profileData.user_id }, { forceRefresh });
            setData({ ...profileData, all_clips: clipsData });
          } catch (e) {
            console.error("Failed to load editor clips for heatmap", e);
            setData(profileData);
          }
        }
      })
      .catch((e) => {
        console.warn("Profile load failed:", e?.message || e);
        setErr("not found");
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  }, [username, id]);

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [load]);

  return { data, err, loading, showTimeout, load };
}

export function useMyProfileData() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const timer5000 = useRef(null);

  const load = useCallback((forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    getMyFullProfile({ forceRefresh })
      .then(async (profileData) => {
        if (profileData && profileData.role === "EDITOR") {
          try {
            const [dashData, clipsData] = await Promise.all([
              getDashboard(20, 0, { forceRefresh }),
              listClips({ editor_id: profileData.user_id }, { forceRefresh })
            ]);
            setData({ ...profileData, ...dashData, dashboard: dashData, all_clips: clipsData });
          } catch (e) {
            console.error("Failed to load editor dashboard details", e);
            setData(profileData);
          }
        } else {
          setData(profileData);
        }
      })
      .catch((err) => {
        console.warn("Profile load failed:", err?.message || err);
        setError("Failed to load profile. Please try again.");
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [load]);

  return { data, loading, showTimeout, error, load };
}
