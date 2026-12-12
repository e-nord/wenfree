import React from 'react';

export default function HeatmapLegend() {
    return (
        <div className="flex items-center justify-end gap-2 text-xs font-medium text-slate-500 mt-4 px-2">
            <span>0 / {0}</span>
            <div className="flex gap-1 h-3 drop-shadow-sm">
                <div className="w-4 bg-slate-100 rounded-sm"></div>
                <div className="w-4 bg-brand-50 rounded-sm"></div>
                <div className="w-4 bg-brand-100 rounded-sm"></div>
                <div className="w-4 bg-brand-200 rounded-sm"></div>
                <div className="w-4 bg-brand-300 rounded-sm"></div>
                <div className="w-4 bg-brand-400 rounded-sm"></div>
                <div className="w-4 bg-brand-500 rounded-sm"></div>
            </div>
            <span>All</span>
        </div>
    );
}
