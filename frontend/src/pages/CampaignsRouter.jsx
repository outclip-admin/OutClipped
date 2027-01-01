import React from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import Campaigns from "@/pages/Campaigns";
import EditorDashboard from "@/pages/EditorDashboard";
import EditorMyCampaigns from "@/pages/EditorMyCampaigns";
import CreatorCampaigns from "@/pages/CreatorCampaigns";

export default function CampaignsRouter() {
  const { user } = useAuth();
  const location = useLocation();
  if (user?.role === "CREATOR") return <CreatorCampaigns />;
  if (user?.role === "EDITOR") {
    const params = new URLSearchParams(location.search);
    const tab = (params.get("tab") || "").toLowerCase();
    const view = (params.get("view") || "").toLowerCase();
    if (tab === "enrolled" || view === "my") {
      return <EditorMyCampaigns />;
    }
    return <EditorDashboard />;
  }
  return <Campaigns />;
}
