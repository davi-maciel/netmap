"use client";

import React from "react";

const LogoutButton = ({ onClick }) => {
    return (
        <button
            onClick={onClick}
            className="w-full flex items-center gap-3 rounded-xl px-3 min-h-11 hover:bg-slate-100"
            title="Logout"
        >
            <svg className="w-5 h-5 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span className="text-gray-700 font-medium text-sm">Logout</span>
        </button>
    );
};

export default LogoutButton;
