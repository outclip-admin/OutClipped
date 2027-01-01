import React from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { EditorLayout } from "@/components/layout/EditorLayout";
import CreatorLayout, { RoleAwareLayout } from "@/components/CreatorLayout";
import AuthLoadingScreen from "@/components/AuthLoadingScreen";
import Landing from "@/pages/Landing";
import AuthCallback from "@/pages/AuthCallback";
import DashboardRouter from "@/pages/DashboardRouter";
import CampaignsRouter from "@/pages/CampaignsRouter";
import CampaignDetail from "@/pages/CampaignDetail";
import CampaignSubmissions from "@/pages/CampaignSubmissions";
import CreateCampaign from "@/pages/CreateCampaign";
import CampaignFunding from "@/pages/CampaignFunding";
import Leaderboard from "@/pages/Leaderboard";
import Resources from "@/pages/Resources";
import Profile, { PublicProfile } from "@/pages/Profile";
import ContactUs from "@/pages/ContactUs";
import AdminDashboard from "@/pages/AdminDashboard";
import CreatorDashboard from "@/pages/CreatorDashboard";
import CreatorWallet from "@/pages/CreatorWallet";
import CampaignSettlementDashboard from "@/pages/CampaignSettlementDashboard";
import AdminWithdrawals from "@/pages/AdminWithdrawals";
import Talent from "@/pages/Talent";
import Earnings from "@/pages/Earnings";
import EditorMyCampaigns from "@/pages/EditorMyCampaigns";
import CreatorApply from "@/pages/CreatorApply";
import Onboarding from "@/pages/Onboarding";
import SocialVerification from "@/pages/SocialVerification";
import "@/App.css";

const Protected = ({ children, role, state, allowRoleless = false }) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <AuthLoadingScreen label="Loading workspace…" testId="app-auth-loading" />;
  if (!user) {
    const campMatch = location.pathname.match(/^\/(?:app\/)?campaigns\/([^/]+)/);
    if (campMatch && campMatch[1] && campMatch[1] !== "new") {
      sessionStorage.setItem("redirect_to_campaign", campMatch[1]);
    }
    return <Navigate to="/" replace state={state || { fromDashboard: true }} />;
  }
  if (!allowRoleless && !user.role) return <Navigate to="/onboarding" replace />;
  if (role && user.role !== role && user.role !== "ADMIN") return <Navigate to="/app/dashboard" replace />;
  return children;
};

function Router() {
  const location = useLocation();
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/u/:username" element={<PublicProfile />} />
      <Route path="/talent/:username" element={<PublicProfile />} />
      <Route path="/profile/:id" element={<PublicProfile />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/onboarding" element={<Protected allowRoleless><Onboarding /></Protected>} />
      <Route path="/creator-apply" element={<CreatorApply />} />
      
      {/* Guarded Private-Beta App Routes */}
      <Route path="/campaigns"         element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignsRouter /></RoleAwareLayout></Protected>} />
      <Route path="/campaigns/:id"     element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignDetail /></RoleAwareLayout></Protected>} />
      <Route path="/campaigns/:id/submissions" element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignSubmissions /></RoleAwareLayout></Protected>} />
      <Route path="/app/campaigns"     element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignsRouter /></RoleAwareLayout></Protected>} />
      <Route path="/app/campaigns/:id" element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignDetail /></RoleAwareLayout></Protected>} />
      <Route path="/app/campaigns/:id/submissions" element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><CampaignSubmissions /></RoleAwareLayout></Protected>} />
      <Route path="/app/leaderboard"   element={<Protected state={{ fromDashboard: true }}><AppLayout><Leaderboard /></AppLayout></Protected>} />

      {/* Protected App Routes */}
      <Route path="/app/dashboard"     element={<Protected state={{ fromDashboard: true }}><RoleAwareLayout><DashboardRouter /></RoleAwareLayout></Protected>} />
      <Route path="/app/analytics"     element={<Protected role="CREATOR"><CreatorLayout><CreatorDashboard view="analytics" /></CreatorLayout></Protected>} />
      <Route path="/app/wallet"        element={<Protected role="CREATOR"><CreatorLayout><CreatorWallet /></CreatorLayout></Protected>} />
      <Route path="/app/campaigns/new" element={<Protected role="CREATOR"><CreatorLayout><CreateCampaign /></CreatorLayout></Protected>} />
      <Route path="/app/campaigns/:id/funding" element={<Protected role="CREATOR"><CreatorLayout><CampaignFunding /></CreatorLayout></Protected>} />
      <Route path="/app/resources"     element={<Protected><RoleAwareLayout><Resources /></RoleAwareLayout></Protected>} />
      <Route path="/app/talent"        element={<Protected role="CREATOR"><RoleAwareLayout><Talent /></RoleAwareLayout></Protected>} />
      <Route path="/app/earnings"      element={<Protected role="EDITOR"><AppLayout><Earnings /></AppLayout></Protected>} />
      <Route path="/app/my-campaigns"  element={<Protected role="EDITOR"><EditorLayout><EditorMyCampaigns /></EditorLayout></Protected>} />
      <Route path="/app/profile"       element={<Protected><RoleAwareLayout><Profile /></RoleAwareLayout></Protected>} />
      <Route path="/app/contact"       element={<Protected><RoleAwareLayout><ContactUs /></RoleAwareLayout></Protected>} />
      <Route path="/app/social-verification" element={<Protected><AppLayout><SocialVerification /></AppLayout></Protected>} />
      <Route path="/admin" element={<Navigate to="/app/admin" replace />} />
      <Route path="/app/admin" element={<Protected role="ADMIN"><AppLayout><AdminDashboard /></AppLayout></Protected>} />
      <Route path="/app/admin/settlements" element={<Protected role="ADMIN"><AppLayout><CampaignSettlementDashboard /></AppLayout></Protected>} />
      <Route path="/app/admin/withdrawals" element={<Protected role="ADMIN"><AppLayout><AdminWithdrawals /></AppLayout></Protected>} />
      
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}



export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Router />
      </AuthProvider>
    </BrowserRouter>
  );
}


