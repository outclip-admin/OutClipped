import React from "react";
import { Sidebar } from "@/components/layout/Sidebar";

export const AppLayout = ({ children }) => (
  <div className="flex bg-white min-h-screen" data-testid="app-layout">
    <Sidebar />
    <main className="flex-1 px-6 py-8 md:px-12 md:py-10 max-w-[1600px] w-full">{children}</main>
  </div>
);
