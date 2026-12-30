import React from 'react';
import { ArrowDown, ArrowUp, EyeOff, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DashboardWidgetId } from './types';

interface WidgetFrameProps {
  id: DashboardWidgetId;
  title: string;
  colSpanClass: string;
  editMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onHide: () => void;
  draggable?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  children: React.ReactNode;
}

export function WidgetFrame({
  id,
  title,
  colSpanClass,
  editMode,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onHide,
  draggable = false,
  isDragging = false,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  children,
}: WidgetFrameProps) {
  const { t } = useTranslation();

  return (
    <div
      data-testid={`widget-frame-${id}`}
      draggable={editMode && draggable}
      onDragStart={editMode ? onDragStart : undefined}
      onDragOver={editMode ? onDragOver : undefined}
      onDragLeave={editMode ? onDragLeave : undefined}
      onDrop={editMode ? onDrop : undefined}
      onDragEnd={editMode ? onDragEnd : undefined}
      className={`col-span-1 ${colSpanClass} flex flex-col transition-all ${
        editMode
          ? isDragOver
            ? 'rounded-xl ring-2 ring-[#1F6F5C] bg-[#1F6F5C]/5 p-2 gap-2'
            : 'rounded-xl ring-1 ring-[#1F6F5C]/45 bg-[var(--rm-surface-muted)] p-2 gap-2'
          : ''
      } ${isDragging ? 'opacity-50' : ''}`}
    >
      {editMode && (
        <div
          className={`flex items-center justify-between gap-2 px-2 py-1 text-xs ${
            draggable ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {draggable && (
              <GripVertical
                className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="font-semibold text-[var(--rm-ink)] truncate">
              {title}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={!canMoveUp}
              aria-label={t('dashboard.moveUp')}
              title={t('dashboard.moveUp')}
              className="p-1.5 rounded-md border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] hover:border-[#1F6F5C] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={!canMoveDown}
              aria-label={t('dashboard.moveDown')}
              title={t('dashboard.moveDown')}
              className="p-1.5 rounded-md border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] hover:border-[#1F6F5C] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onHide}
              aria-label={t('dashboard.hideWidget')}
              title={t('dashboard.hideWidget')}
              className="p-1.5 rounded-md border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink-muted)] hover:text-[#C24B4B] hover:border-[#C24B4B] cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 flex flex-col">{children}</div>
    </div>
  );
}
