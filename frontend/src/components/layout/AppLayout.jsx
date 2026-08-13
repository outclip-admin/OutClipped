import React from "react";
import { Banknote } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import { useAuth } from "@/contexts/AuthContext";

export const AppLayout = ({ children }) => {
  const { user } = useAuth();
  const [showConversion, setShowConversion] = React.useState(false);
  return (
    <div className="flex bg-white min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-6 md:px-8 lg:px-10 py-6 sm:py-8">
        <div className="w-full max-w-7xl mx-auto">
          {user && (
            <div className="flex justify-end items-center mb-6 space-x-4">
              <button
                type="button"
                className="p-1 rounded-full hover:bg-gray-100"
                onClick={() => setShowConversion(true)}
                aria-label="OCV conversion"
              >
                <Banknote size={20} />
              </button>
              <NotificationsCenter />
            </div>
          )}
          {children}
        </div>
      </main>
      {showConversion && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 z-50" onClick={() => setShowConversion(false)}>
          <div className="bg-white p-6 rounded shadow-lg" onClick={e => e.stopPropagation()}>
            <h2 className="font-display text-xl mb-4">OCV to INR Conversion</h2>
            <p className="mb-2">1 INR = 10 OCV (i.e., INR = OCV ÷ 10)</p>
            <p className="font-mono">Example: 250 OCV = ₹{Math.round(250 / 10)}</p>
            <button className="mt-4 oc-btn oc-btn-primary" onClick={() => setShowConversion(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
};