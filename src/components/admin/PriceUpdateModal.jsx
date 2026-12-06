import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  loadIngredientsForPriceUpdate,
  loadPriceUpdateMeta,
  updateEuropeanPricesWithAI
} from '../../lib/priceUpdater';

const PriceUpdateModal = ({ isOpen, onClose, initialIngredients = null }) => {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language || 'bg';

  const [fetchedIngredients, setFetchedIngredients] = useState([]);
  const [lastMeta, setLastMeta] = useState(null);
  const [mode, setMode] = useState('all'); // 'all' | 'missing'
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const abortRef = useRef(null);
  const hasInitial = Array.isArray(initialIngredients) && initialIngredients.length > 0;
  const ingredients = hasInitial
    ? initialIngredients.filter((ing) => ing.is_deleted !== true)
    : fetchedIngredients;
  const loadingList = isOpen && !hasInitial && fetchedIngredients.length === 0 && !errorMsg;

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    loadPriceUpdateMeta().then((meta) => {
      if (active && meta) setLastMeta(meta);
    });

    if (!hasInitial) {
      loadIngredientsForPriceUpdate()
        .then((list) => {
          if (active) setFetchedIngredients(list);
        })
        .catch((err) => {
          if (active) setErrorMsg(err?.message || t('price_updater.load_error', 'Грешка при зареждане на продуктите.'));
        });
    }

    return () => {
      active = false;
    };
  }, [isOpen, hasInitial, t]);

  if (!isOpen) return null;

  const missingCount = ingredients.filter((ing) => !(Number(ing.price_per_100) > 0)).length;
  const targetCount = mode === 'missing' ? missingCount : ingredients.length;
  const percent = progress?.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  const formatMetaDate = (iso) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString(currentLang === 'bg' ? 'bg-BG' : currentLang, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  };

  const handleStart = async () => {
    if (running || targetCount === 0) return;
    setRunning(true);
    setResult(null);
    setErrorMsg('');
    setProgress({ total: targetCount, processed: 0, updated: 0, skipped: 0, failedBatches: 0, recentChanges: [] });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const summary = await updateEuropeanPricesWithAI({
        ingredients,
        mode,
        signal: controller.signal,
        onProgress: (p) => setProgress(p)
      });
      setResult(summary);
      if (summary.savedMeta) {
        setLastMeta(summary.savedMeta);
      }
      if (summary.failedBatches > 0 && summary.lastError) {
        setErrorMsg(
          t('price_updater.partial_error', {
            count: summary.updated,
            error: summary.lastError,
            defaultValue: `Някои партиди не успяха (${summary.lastError}). Успешно записани във Firestore: ${summary.updated}.`
          })
        );
      }
    } catch (err) {
      if (err?.message === 'NO_API_KEY') {
        setErrorMsg(t('price_updater.no_api_key', 'Изисква конфигуриран Google (Gemini) API ключ.'));
      } else {
        setErrorMsg(err?.message || t('price_updater.error', 'Възникна грешка при актуализацията на цените.'));
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
  };

  const handleClose = () => {
    if (running) {
      handleStop();
    }
    setResult(null);
    setProgress(null);
    setErrorMsg('');
    onClose();
  };

  const previewList = result?.changes?.slice(0, 12) || progress?.recentChanges || [];

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-surface-dark border border-primary/30 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-primary/20 bg-background-dark/40">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <span className="material-symbols-outlined text-xl">euro</span>
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-100 truncate">
                {t('price_updater.modal_title', 'Актуализация на европейски цени (AI)')}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {t('price_updater.modal_subtitle', 'Средни потребителски цени в EUR за 100g / 100ml')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            aria-label={t('common.buttons.close', 'Затвори')}
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {loadingList ? (
            <div className="py-10 flex flex-col items-center gap-2 text-slate-400 text-xs font-bold">
              <span className="material-symbols-outlined text-3xl text-primary animate-spin">refresh</span>
              <span>{t('common.status.loading', 'Зареждане...')}</span>
            </div>
          ) : (
            <>
              {/* Last Update Status Banner */}
              <div className="px-3.5 py-2.5 rounded-2xl bg-background-dark/40 border border-primary/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-primary">history</span>
                  <span>{t('price_updater.last_updated_label', 'Последна актуализация:')}</span>
                </span>
                <span className="font-bold text-slate-200 text-right">
                  {lastMeta?.lastUpdatedAt ? (
                    <>
                      {formatMetaDate(lastMeta.lastUpdatedAt)}{' '}
                      <span className="text-emerald-400">
                        ({lastMeta.updatedCount}/{lastMeta.totalCount})
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-400">{t('price_updater.never_updated', 'Все още не е извършвана')}</span>
                  )}
                </span>
              </div>

              {/* Scope Selector: All vs Missing */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setMode('all')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                    mode === 'all'
                      ? 'bg-primary/15 border-primary text-primary shadow-sm'
                      : 'bg-background-dark/50 border-primary/15 text-slate-300 hover:border-primary/35'
                  }`}
                >
                  <div className="text-xs font-extrabold">{t('price_updater.mode_all', 'Всички продукти')}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    {ingredients.length} {t('price_updater.items_unit', 'продукта')}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setMode('missing')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer disabled:opacity-60 ${
                    mode === 'missing'
                      ? 'bg-primary/15 border-primary text-primary shadow-sm'
                      : 'bg-background-dark/50 border-primary/15 text-slate-300 hover:border-primary/35'
                  }`}
                >
                  <div className="text-xs font-extrabold">{t('price_updater.mode_missing', 'Само липсващите')}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    {missingCount} {t('price_updater.items_unit', 'продукта')}
                  </div>
                </button>
              </div>

              {/* Error / Partial Warning Banner */}
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-bold flex items-start gap-2">
                  <span className="material-symbols-outlined text-base shrink-0 mt-0.5">warning</span>
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Progress Bar */}
              {progress && (
                <div className="p-3.5 rounded-2xl bg-background-dark/50 border border-primary/15 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-300">
                      {running
                        ? t('price_updater.processing', 'Обработка с AI...')
                        : result?.aborted
                        ? t('price_updater.stopped', 'Спряно от потребителя')
                        : t('price_updater.completed', 'Актуализацията завърши')}
                    </span>
                    <span className="text-primary">
                      {progress.processed} / {progress.total} ({percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-surface-dark rounded-full overflow-hidden border border-primary/15">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-primary transition-all duration-300"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {t('price_updater.saved_in_db', 'Записани в базата')}:{' '}
                      <strong className="text-emerald-400">{progress.updated}</strong>
                    </span>
                    <span>
                      {t('price_updater.skipped_count', 'Пропуснати')}: <strong>{progress.skipped}</strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Preview of Updated Prices */}
              {previewList.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    {t('price_updater.recent_updates', 'Последни актуализации')}
                  </p>
                  <div className="max-h-44 overflow-y-auto divide-y divide-primary/10 rounded-2xl border border-primary/15 bg-background-dark/40">
                    {previewList.map((item) => {
                      const label = currentLang === 'bg' ? item.name_bg : (item.name_en || item.name_bg);
                      const unit = item.is_liquid ? '100ml' : '100g';
                      return (
                        <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-200 font-semibold truncate">{label}</span>
                          <span className="shrink-0 font-bold tabular-nums">
                            <span className="text-slate-400">{item.prevPrice.toFixed(2)} €</span>
                            <span className="mx-1 text-primary">➔</span>
                            <span className="text-emerald-400">{item.nextPrice.toFixed(2)} €/{unit}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-4 border-t border-primary/20 bg-background-dark/40 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl border border-primary/25 text-slate-300 hover:bg-primary/10 text-xs font-bold cursor-pointer transition-colors"
          >
            {running ? t('price_updater.stop_and_close', 'Спри и затвори') : t('common.buttons.close', 'Затвори')}
          </button>

          {running ? (
            <button
              type="button"
              onClick={handleStop}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-md transition-colors"
            >
              <span className="material-symbols-outlined text-base">stop_circle</span>
              <span>{t('price_updater.stop_btn', 'Спри')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={loadingList || targetCount === 0}
              onClick={handleStart}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-background-dark text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-md hover:brightness-110 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50 disabled:hover:scale-100"
            >
              <span className="material-symbols-outlined text-base">auto_awesome</span>
              <span>{t('price_updater.start_btn', 'Актуализирай цени')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default PriceUpdateModal;
