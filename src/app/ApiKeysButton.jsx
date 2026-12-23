"use client";

import React from "react";

/**
 * ApiKeysButton - Opens the API keys card
 * - Sits next to the logout button and matches its style
 */
const ApiKeysButton = ({ onClick }) => {
  return (
    <button
      onClick={onClick}
      className="absolute bottom-5 right-34 z-10 px-4 py-2.5 bg-white/80 backdrop-blur-md border border-white/30 rounded-xl shadow-lg hover:bg-white/90 transition-all hover:scale-105 active:scale-95 flex items-center gap-2"
      title="Let AI agents manage your network"
    >
      <svg
        className="w-5 h-5 text-gray-700"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
        />
      </svg>
      <span className="text-gray-700 font-medium text-sm">API keys</span>
    </button>
  );
};

export default ApiKeysButton;
