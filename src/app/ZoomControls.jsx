"use client";

import styles from "./page.module.css";

const ZoomControls = ({ onZoomIn, onZoomOut }) => {
    return (
        <div className={`${styles.zoom} absolute z-10 flex flex-col bg-white/80 backdrop-blur-md border border-white/30 rounded-xl shadow-lg overflow-hidden`}>
            <button
                onClick={onZoomIn}
                className="w-11 h-11 flex items-center justify-center hover:bg-white/90 transition-colors active:bg-white/70"
                aria-label="Zoom In"
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={2.5}
                    stroke="currentColor"
                    className="w-5 h-5 text-gray-700"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 4.5v15m7.5-7.5h-15"
                    />
                </svg>
            </button>
            <div className="h-[1px] w-full bg-gray-200/50" />
            <button
                onClick={onZoomOut}
                className="w-11 h-11 flex items-center justify-center hover:bg-white/90 transition-colors active:bg-white/70"
                aria-label="Zoom Out"
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={2.5}
                    stroke="currentColor"
                    className="w-5 h-5 text-gray-700"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M5 12h14"
                    />
                </svg>
            </button>
        </div>
    );
};

export default ZoomControls;
