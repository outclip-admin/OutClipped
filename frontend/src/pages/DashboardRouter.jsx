import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import EditorDashboard from "@/pages/EditorDashboard";
import CreatorDashboard from "@/pages/CreatorDashboard";

export default function DashboardRouter() {
  const { user } = useAuth();
  if (!user?.role) return <Navigate to="/onboarding" replace />;
  // done by freebuff — each role gets its own dashboard
  if (user.role === "ADMIN") return <Navigate to="/app/admin" replace />;
  if (user.role === "CREATOR") return <CreatorDashboard />;
  return <EditorDashboard />;
}
