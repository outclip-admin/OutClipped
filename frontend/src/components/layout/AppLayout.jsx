import React from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import { useAuth } from "@/contexts/AuthContext";

export const AppLayout = ({ children }) => {
  const { user } = useAuth();
  return (
    <div className="flex bg-white min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 px-8 py-10 lg:px-12">
        <div className="max-w-7xl mx-auto">
          {user && (
            <div className="flex justify-end items-center mb-6">
              <NotificationsCenter />
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
};