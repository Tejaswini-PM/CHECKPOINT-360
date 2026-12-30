import React from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  FileCheck2,
  FileWarning,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';

export interface LinkedCounts {
  documents_uploaded: number;
  documents_missing: number;
  officer_remarks: number;
  goods_flags: number;
  supervisor_review_pending: number;
  inspections_count?: number;
  seizure_cases_count?: number;
}

interface LinkedCaseBadgesProps {
  counts: LinkedCounts;
  onClickDocs?: () => void;
  onClickRemarks?: () => void;
  onClickFlags?: () => void;
  onClickInspections?: () => void;
}

/** Real SQLite-backed linked-case status indicators shared across all 4 workflow modules. */
export const LinkedCaseBadges: React.FC<LinkedCaseBadgesProps> = ({
  counts,
  onClickDocs,
  onClickRemarks,
  onClickFlags,
  onClickInspections,
}) => {
  return (
    <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
      <button
        type="button"
        onClick={onClickDocs}
        className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 flex items-center gap-1 hover:bg-blue-100"
      >
        <FileCheck2 className="w-3 h-3" /> {counts.documents_uploaded} Documents Uploaded
      </button>
      {counts.documents_missing > 0 && (
        <button
          type="button"
          onClick={onClickDocs}
          className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800 flex items-center gap-1 hover:bg-amber-100"
        >
          <FileWarning className="w-3 h-3" /> {counts.documents_missing} Documents Missing
        </button>
      )}
      <button
        type="button"
        onClick={onClickRemarks}
        className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-300 text-slate-700 flex items-center gap-1 hover:bg-slate-200"
      >
        <MessageSquare className="w-3 h-3" /> {counts.officer_remarks} Officer Remark{counts.officer_remarks === 1 ? '' : 's'}
      </button>
      {counts.goods_flags > 0 && (
        <button
          type="button"
          onClick={onClickFlags}
          className="px-2.5 py-1 rounded-full bg-red-50 border border-red-300 text-red-800 flex items-center gap-1 hover:bg-red-100"
        >
          <AlertTriangle className="w-3 h-3" /> {counts.goods_flags} Goods Inspection Flag{counts.goods_flags === 1 ? '' : 's'}
        </button>
      )}
      {counts.supervisor_review_pending > 0 && (
        <button
          type="button"
          onClick={onClickFlags}
          className="px-2.5 py-1 rounded-full bg-purple-50 border border-purple-300 text-purple-800 flex items-center gap-1 hover:bg-purple-100"
        >
          <ShieldAlert className="w-3 h-3" /> Supervisor Review Pending ({counts.supervisor_review_pending})
        </button>
      )}
      {counts.inspections_count !== undefined && (
        <button
          type="button"
          onClick={onClickInspections}
          className="px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-800 flex items-center gap-1 hover:bg-teal-100"
        >
          <ClipboardCheck className="w-3 h-3" /> {counts.inspections_count} Inspection{counts.inspections_count === 1 ? '' : 's'}
        </button>
      )}
    </div>
  );
};
