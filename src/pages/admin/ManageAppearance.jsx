import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { TEMPLATES, getTemplateMeta } from '../../templates/registry';
import { logActivity } from '../../lib/activityLogger';

const ManageAppearance = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { templateId, theme } = useTheme();

  const [draftTemplateId, setDraftTemplateId] = useState(null);
  const selectedTemplateId = draftTemplateId ?? templateId;
  const selectedMeta = getTemplateMeta(selectedTemplateId);

  const [previewMode, setPreviewMode] = useState(() => (theme === 'light' ? 'light' : 'dark'));
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [appearanceMeta, setAppearanceMeta] = useState(null);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'appearance'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setAppearanceMeta({
            updatedBy: data?.updatedBy || null,
            updatedAt: data?.updatedAt?.toDate ? data.updatedAt.toDate() : null,
          });
        } else {
          setAppearanceMeta(null);
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const hasUnsavedChanges = selectedTemplateId !== templateId;

  const handleSelectTemplate = (id) => {
    setFeedback(null);
    setDraftTemplateId(id === templateId ? null : id);
  };

  const handleSave = async () => {
    if (!user?.uid) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      await setDoc(
        doc(db, 'settings', 'appearance'),
        {
          templateId: selectedTemplateId,
          updatedAt: serverTimestamp(),
          updatedBy: user.email || user.uid,
        },
        { merge: true }
      );
      await logActivity(
        user.uid,
        user.email,
        'update_appearance',
        `Changed global appearance template to ${selectedTemplateId}`
      );
      setDraftTemplateId(null);
      setFeedback({ type: 'success', message: t('appearance.save_success') });
    } catch (error) {
      console.error('Error saving appearance template:', error);
      setFeedback({
        type: 'error',
        message: `${t('appearance.save_error')}: ${error.message}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const palette = selectedMeta.swatches[previewMode];
  const headingFont =
    selectedMeta.fonts.heading === 'Playfair Display'
      ? "'Playfair Display', Georgia, serif"
      : `'${selectedMeta.fonts.heading}', sans-serif`;
  const bodyFont = `'${selectedMeta.fonts.body}', sans-serif`;

  const layoutLabelKey = 'appearance.layout_classic';

  return (
    <div className="flex-1 flex flex-col w-full lg:max-w-[1200px] mx-auto lg:pt-5 bg-background-dark pb-24">
      {/* Sticky Header */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 p-4 bg-surface-dark/90 backdrop-blur-md border-b lg:border border-brand-border lg:rounded-2xl">
        <div className="flex items-center min-w-0">
          <button
            type="button"
            onClick={() => navigate('/admin')}
            aria-label={t('common.buttons.back')}
            title={t('common.buttons.back')}
            className="p-2 mr-2 text-slate-400 hover:text-primary transition-colors cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-100 truncate">
              {t('appearance.title')}
            </h1>
            <p className="text-xs font-medium text-primary/80 truncate">
              {t('appearance.subtitle')}
            </p>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-brand-surfaceMuted border border-brand-border text-xs text-slate-300 shrink-0">
          <span className="material-symbols-outlined text-base text-primary">public</span>
          <span>{t('appearance.global_notice_short')}</span>
        </div>
      </div>

      <div className="p-4 flex flex-col gap-6">
        {/* Global scope info banner */}
        <div className="rounded-2xl bg-surface-dark/80 border border-brand-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">palette</span>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100">
                {t('appearance.global_scope_title')}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('appearance.global_scope_desc')}
              </p>
            </div>
          </div>

          {appearanceMeta?.updatedBy && (
            <div className="text-[11px] text-slate-400 sm:text-right shrink-0">
              <div>
                {t('appearance.last_updated_by')}:{' '}
                <span className="font-semibold text-slate-200">{appearanceMeta.updatedBy}</span>
              </div>
              {appearanceMeta.updatedAt && (
                <div>{appearanceMeta.updatedAt.toLocaleString()}</div>
              )}
            </div>
          )}
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`rounded-xl p-3.5 border flex items-center gap-2.5 text-sm font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-400'
            }`}
          >
            <span className="material-symbols-outlined text-lg shrink-0">
              {feedback.type === 'success' ? 'check_circle' : 'error'}
            </span>
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Template Selector Grid */}
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400 mb-3">
            {t('appearance.choose_template')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {TEMPLATES.map((tpl) => {
              const isSelected = selectedTemplateId === tpl.id;
              const isLiveActive = templateId === tpl.id;
              const darkSwatch = tpl.swatches.dark;
              const lightSwatch = tpl.swatches.light;

              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl.id)}
                  className={`text-left rounded-2xl p-5 border transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-surface-dark border-primary ring-2 ring-primary/30 shadow-lg shadow-primary/15'
                      : 'bg-surface-dark/70 border-brand-border hover:border-primary/50'
                  }`}
                >
                  <div className="space-y-3 w-full">
                    {/* Top Row: Badges */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-brand-surfaceMuted border border-brand-border text-slate-300">
                        {tpl.id}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isLiveActive && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            <span className="size-1.5 rounded-full bg-emerald-400" />
                            {t('appearance.active_badge')}
                          </span>
                        )}
                        {isSelected && !isLiveActive && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary text-background-dark">
                            {t('appearance.selected_badge')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Title & Tagline */}
                    <div>
                      <h3 className="text-lg font-bold text-slate-100">
                        {t(tpl.nameKey)}
                      </h3>
                      <p className="text-xs font-semibold text-primary mt-0.5">
                        {t(tpl.taglineKey)}
                      </p>
                      <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                        {t(tpl.descriptionKey)}
                      </p>
                    </div>
                  </div>

                  {/* Swatches & Typography metadata */}
                  <div className="w-full pt-3 border-t border-brand-border/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">
                        {t('appearance.fonts_label')}:{' '}
                        <strong className="text-slate-200">{tpl.fonts.heading}</strong>
                        {tpl.fonts.heading !== tpl.fonts.body ? ` / ${tpl.fonts.body}` : ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5" title="Dark palette">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          {t('appearance.dark_short')}
                        </span>
                        {[darkSwatch.bg, darkSwatch.surface, darkSwatch.primary, darkSwatch.secondary].map(
                          (hex, idx) => (
                            <span
                              key={idx}
                              className="size-4 rounded-full border border-brand-border"
                              style={{ backgroundColor: hex }}
                            />
                          )
                        )}
                      </div>

                      <div className="flex items-center gap-1.5" title="Light palette">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          {t('appearance.light_short')}
                        </span>
                        {[lightSwatch.bg, lightSwatch.surface, lightSwatch.primary, lightSwatch.secondary].map(
                          (hex, idx) => (
                            <span
                              key={idx}
                              className="size-4 rounded-full border border-brand-border"
                              style={{ backgroundColor: hex }}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Live Preview Panel */}
        <div className="rounded-2xl bg-surface-dark/80 border border-brand-border p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">preview</span>
                {t('appearance.live_preview_title')}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('appearance.preview_meta', {
                  name: t(selectedMeta.nameKey),
                  layout: t(layoutLabelKey),
                })}
              </p>
            </div>

            {/* Dark / Light preview toggle */}
            <div className="inline-flex items-center p-1 rounded-xl bg-brand-surfaceMuted border border-brand-border self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setPreviewMode('dark')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  previewMode === 'dark'
                    ? 'bg-primary text-background-dark'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-sm">dark_mode</span>
                {t('appearance.preview_dark')}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('light')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  previewMode === 'light'
                    ? 'bg-primary text-background-dark'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <span className="material-symbols-outlined text-sm">light_mode</span>
                {t('appearance.preview_light')}
              </button>
            </div>
          </div>

          {/* Miniature Template Preview Frame */}
          <div
            className="overflow-hidden border transition-all duration-300"
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
              borderColor: palette.border,
              borderRadius: selectedMeta.radius.card,
              fontFamily: bodyFont,
            }}
          >
            {/* Preview Shell Chrome */}
            {selectedMeta.id === 'editorial-bistro' ? (
              <div
                className="px-4 py-3 border-b flex items-center justify-between gap-3"
                style={{ backgroundColor: palette.surface, borderColor: palette.border }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="size-7 flex items-center justify-center material-symbols-outlined text-base border"
                    style={{
                      backgroundColor: palette.elevated,
                      color: palette.primary,
                      borderColor: palette.border,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    menu
                  </span>
                  <span
                    className="size-7 flex items-center justify-center text-xs font-bold border"
                    style={{
                      backgroundColor: palette.primary,
                      color: palette.onPrimary,
                      borderColor: palette.border,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    EB
                  </span>
                  <span className="text-sm font-bold" style={{ fontFamily: headingFont, color: palette.text }}>
                    {t('app.full_name')}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold" style={{ color: palette.textMuted }}>
                  <span style={{ color: palette.primary }}>{t('nav.recipes')}</span>
                  <span
                    className="px-2.5 py-1 text-[11px] font-bold"
                    style={{
                      backgroundColor: palette.primary,
                      color: palette.onPrimary,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    Chef AI
                  </span>
                </div>
              </div>
            ) : selectedMeta.id === 'fresh-market' ? (
              <div
                className="px-4 py-3 border-b flex items-center justify-between gap-3"
                style={{ backgroundColor: palette.surface, borderColor: palette.border }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="size-7 flex items-center justify-center material-symbols-outlined text-base"
                    style={{
                      backgroundColor: palette.elevated,
                      color: palette.primary,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    menu
                  </span>
                  <span
                    className="size-7 flex items-center justify-center text-xs font-extrabold"
                    style={{
                      backgroundColor: palette.primary,
                      color: palette.onPrimary,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    FM
                  </span>
                  <span className="text-sm font-extrabold" style={{ fontFamily: headingFont }}>
                    {t('app.full_name')}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold" style={{ color: palette.textMuted }}>
                  <span style={{ color: palette.primary }}>{t('nav.recipes')}</span>
                  <span
                    className="px-3 py-1 text-[11px] font-bold"
                    style={{
                      backgroundColor: palette.primary,
                      color: palette.onPrimary,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    + {t('nav.add_recipe')}
                  </span>
                </div>
              </div>
            ) : (
              <div
                className="px-4 py-3 border-b flex items-center justify-between gap-3"
                style={{ backgroundColor: palette.surface, borderColor: palette.border }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="size-7 rounded-lg flex items-center justify-center text-xs font-black"
                    style={{ backgroundColor: palette.primary, color: palette.onPrimary }}
                  >
                    AG
                  </span>
                  <span className="text-sm font-bold" style={{ fontFamily: headingFont }}>
                    {t('app.full_name')}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold" style={{ color: palette.textMuted }}>
                  <span style={{ color: palette.primary }}>{t('nav.recipes')}</span>
                  <span className="hidden sm:inline">{t('nav.pantry')}</span>
                  <span
                    className="px-2.5 py-1 text-[11px] font-bold"
                    style={{
                      backgroundColor: palette.primary,
                      color: palette.onPrimary,
                      borderRadius: selectedMeta.radius.btn,
                    }}
                  >
                    Chef AI
                  </span>
                </div>
              </div>
            )}

            {/* Preview Body */}
            <div className="p-4 sm:p-5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
                {/* Hero Mock */}
                <div
                  className="sm:col-span-7 p-4 border flex flex-col justify-between gap-3"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderRadius: selectedMeta.radius.card,
                  }}
                >
                  <div className="space-y-2">
                    <span
                      className="inline-block px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider"
                      style={{
                        backgroundColor: palette.elevated,
                        color: palette.secondary,
                        borderRadius: selectedMeta.radius.btn,
                      }}
                    >
                      {t('home.featured_badge')}
                    </span>
                    <h3
                      className="text-lg sm:text-xl font-bold leading-snug"
                      style={{ fontFamily: headingFont, color: palette.text }}
                    >
                      {t('appearance.preview_hero_title')}
                    </h3>
                    <p className="text-xs leading-relaxed" style={{ color: palette.textMuted }}>
                      {t('appearance.preview_hero_desc')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <span
                      className="px-3.5 py-1.5 text-xs font-bold"
                      style={{
                        backgroundColor: palette.primary,
                        color: palette.onPrimary,
                        borderRadius: selectedMeta.radius.btn,
                      }}
                    >
                      {t('home.view_btn')}
                    </span>
                    <span
                      className="px-3 py-1.5 text-xs font-semibold border"
                      style={{
                        borderColor: palette.border,
                        color: palette.text,
                        borderRadius: selectedMeta.radius.btn,
                      }}
                    >
                      {t('home.cook_now_btn')}
                    </span>
                  </div>
                </div>

                {/* Recipe Card Mock */}
                <div
                  className="sm:col-span-5 p-4 border flex flex-col justify-between gap-3"
                  style={{
                    backgroundColor: palette.elevated,
                    borderColor: palette.border,
                    borderRadius: selectedMeta.radius.card,
                  }}
                >
                  <div
                    className="h-20 w-full flex items-end p-2.5 border"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderRadius:
                        selectedMeta.id === 'editorial-bistro'
                          ? '0.125rem'
                          : selectedMeta.id === 'fresh-market'
                          ? '1rem'
                          : '0.75rem',
                    }}
                  >
                    <span
                      className="px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: palette.primary,
                        color: palette.onPrimary,
                        borderRadius: selectedMeta.radius.btn,
                      }}
                    >
                      25 {t('weekly_planner.min_suffix')}
                    </span>
                  </div>
                  <div>
                    <div
                      className="text-sm font-bold"
                      style={{ fontFamily: headingFont, color: palette.text }}
                    >
                      {t('appearance.preview_card_title')}
                    </div>
                    <div className="text-[11px] mt-1 flex items-center justify-between" style={{ color: palette.textMuted }}>
                      <span>{t('home.difficulty.medium')}</span>
                      <span style={{ color: palette.secondary }} className="font-bold">
                        ★ 4.9
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky / Bottom Action Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-surface-dark border border-brand-border">
          <div className="text-xs text-slate-400">
            {hasUnsavedChanges
              ? t('appearance.unsaved_hint', { name: t(selectedMeta.nameKey) })
              : t('appearance.synced_hint', { name: t(selectedMeta.nameKey) })}
          </div>
          <div className="flex items-center gap-2.5">
            {hasUnsavedChanges && (
              <button
                type="button"
                onClick={() => setDraftTemplateId(null)}
                className="px-4 py-2.5 rounded-xl border border-brand-border text-xs font-bold text-slate-300 hover:bg-brand-surfaceMuted transition-colors cursor-pointer"
              >
                {t('common.buttons.cancel')}
              </button>
            )}
            <button
              type="button"
              disabled={isSaving || !hasUnsavedChanges}
              onClick={handleSave}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-brand-amberHover text-background-dark font-extrabold text-xs uppercase tracking-wider shadow-md shadow-primary/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-base">
                {isSaving ? 'hourglass_top' : 'save'}
              </span>
              {isSaving ? t('appearance.saving_btn') : t('appearance.save_btn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ManageAppearance;
