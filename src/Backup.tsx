import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Copy, X } from 'lucide-react';

/**
 * 기록 백업 · 옮기기
 *
 * 읽은 책 번호와 완독 시각만 짧은 코드로 만들어요. 예: WEFIC1:1-t5k2ab.2s-t5k3cd
 * (번호와 시각은 36진법, 시각은 초 단위)
 * 이 코드를 링크 뒤에 붙여(#backup=...) 다른 기기에서 열면 불러오기 화면이 떠요.
 * 링크의 # 뒷부분은 서버로 전송되지 않아서, 기록이 어디에도 저장되지 않아요.
 */

const PREFIX = 'WEFIC1:';
const HASH_KEY = 'backup=';

export type ReadRecord = { id: number; updatedAt: number };

export function encodeBackup(records: ReadRecord[]): string {
  return PREFIX + [...records]
    .sort((a, b) => a.id - b.id)
    .map(r => `${r.id.toString(36)}-${Math.floor((r.updatedAt || 0) / 1000).toString(36)}`)
    .join('.');
}

/** 백업 링크 또는 코드를 읽어요. 형식이 틀리면 null. */
export function decodeBackup(input: string, maxId: number): ReadRecord[] | null {
  let text = input.trim();
  const at = text.indexOf(HASH_KEY);
  if (at >= 0) text = text.slice(at + HASH_KEY.length);
  try { text = decodeURIComponent(text); } catch { /* 그대로 사용 */ }
  text = text.trim();
  if (!text.startsWith(PREFIX)) return null;

  const body = text.slice(PREFIX.length);
  if (body === '') return [];

  const seen = new Set<number>();
  const records: ReadRecord[] = [];
  for (const part of body.split('.')) {
    const m = /^([0-9a-z]+)-([0-9a-z]+)$/.exec(part);
    if (!m) return null;
    const id = parseInt(m[1], 36);
    const updatedAt = parseInt(m[2], 36) * 1000;
    if (!Number.isFinite(id) || id < 1 || id > maxId || seen.has(id)) continue;
    seen.add(id);
    records.push({ id, updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0 });
  }
  return records;
}

/** 주소창에 #backup=... 이 있으면 꺼내고, 주소창은 깨끗하게 지워요. */
export function takeBackupFromUrl(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith('#' + HASH_KEY)) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return hash.slice(1);
}

function buildBackupLink(code: string) {
  return `${window.location.origin}/#${HASH_KEY}${code}`;
}

async function copyText(text: string, fallbackInput: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!fallbackInput) return false;
    fallbackInput.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
}

type Step =
  | { kind: 'main' }
  | { kind: 'confirm'; records: ReadRecord[] }
  | { kind: 'done'; count: number };

export function BackupModal({
  open,
  onClose,
  readRecords,
  maxId,
  incoming,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  readRecords: ReadRecord[];
  maxId: number;
  /** 백업 링크로 들어왔을 때 그 내용 */
  incoming: string | null;
  onRestore: (records: ReadRecord[]) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: 'main' });
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const linkInput = useRef<HTMLInputElement>(null);

  const link = useMemo(() => buildBackupLink(encodeBackup(readRecords)), [readRecords]);

  // 열릴 때마다 초기화. 백업 링크로 들어왔으면 바로 확인 단계로.
  useEffect(() => {
    if (!open) return;
    setPasted('');
    setCopied('idle');
    if (incoming) {
      const records = decodeBackup(incoming, maxId);
      if (records) {
        setStep({ kind: 'confirm', records });
        setError('');
      } else {
        setStep({ kind: 'main' });
        setError('링크에 담긴 백업 기록을 읽을 수 없어요. 링크가 잘리지 않았는지 확인해 주세요.');
      }
    } else {
      setStep({ kind: 'main' });
      setError('');
    }
  }, [open, incoming, maxId]);

  // 열려 있는 동안 뒤 화면 스크롤 막기 + Esc로 닫기
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const handleCopy = async () => {
    const ok = await copyText(link, linkInput.current);
    setCopied(ok ? 'ok' : 'fail');
  };

  const handleLoad = () => {
    const records = decodeBackup(pasted, maxId);
    if (!records) {
      setError('백업 링크나 코드가 올바르지 않아요. 복사한 내용을 그대로 붙여 넣어 주세요.');
      return;
    }
    setError('');
    setStep({ kind: 'confirm', records });
  };

  const handleConfirm = (records: ReadRecord[]) => {
    onRestore(records);
    setStep({ kind: 'done', count: records.length });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-title"
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto break-keep"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <h2 id="backup-title" className="text-xl font-black text-gray-900">기록 백업 · 옮기기</h2>
              <button onClick={onClose} aria-label="닫기" className="p-1.5 -mr-1.5 -mt-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {step.kind === 'main' && (
              <>
                <p className="text-sm text-gray-500 leading-relaxed mb-5">
                  체크 기록은 이 브라우저에만 저장돼요. 백업 링크를 복사해 두면 폰을 바꾸거나
                  다른 기기·브라우저에서도 기록을 그대로 불러올 수 있어요.
                </p>

                <div className="rounded-2xl border border-gray-200 p-4 mb-6">
                  <p className="text-xs font-bold text-gray-400 mb-2">
                    내 백업 링크 · 읽은 책 {readRecords.length}권
                  </p>
                  <input
                    ref={linkInput}
                    readOnly
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 mb-3 font-mono"
                  />
                  <button
                    onClick={handleCopy}
                    className="w-full py-2.5 rounded-xl bg-black text-white font-bold text-sm flex items-center justify-center gap-2"
                  >
                    {copied === 'ok' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied === 'ok' ? '복사했어요!' : '백업 링크 복사'}
                  </button>
                  <p className="text-xs text-gray-400 leading-relaxed mt-3">
                    {copied === 'fail'
                      ? '자동 복사가 안 됐어요. 위 칸을 길게 눌러 직접 복사해 주세요.'
                      : '카톡 ‘나와의 채팅’이나 메모에 붙여 넣어 두세요. 다른 기기에서 이 링크를 열면 불러오기 화면이 떠요. 기록이 바뀌면 다시 복사해 주세요.'}
                  </p>
                </div>

                <p className="text-sm font-bold text-gray-900 mb-2">백업 불러오기</p>
                <textarea
                  value={pasted}
                  onChange={(e) => { setPasted(e.target.value); setError(''); }}
                  placeholder="복사해 둔 백업 링크나 코드를 붙여 넣으세요"
                  rows={3}
                  className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-black resize-none"
                />
                {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
                <button
                  onClick={handleLoad}
                  disabled={!pasted.trim()}
                  className="mt-3 w-full py-2.5 rounded-xl bg-gray-100 text-gray-900 font-bold text-sm hover:bg-gray-200 disabled:opacity-40 disabled:hover:bg-gray-100"
                >
                  불러오기
                </button>
              </>
            )}

            {step.kind === 'confirm' && (
              <>
                <div className="rounded-2xl bg-gray-50 p-5 mb-5 text-center">
                  <p className="text-sm text-gray-500 mb-1">백업에서 찾은 기록</p>
                  <p className="text-4xl font-black text-gray-900">
                    {step.records.length}<span className="text-base font-bold text-gray-400 ml-1">권 완독</span>
                  </p>
                </div>
                <p className="text-sm text-gray-500 leading-relaxed mb-5">
                  지금 이 브라우저의 기록(완독 {readRecords.length}권)이 백업 내용으로 <b className="text-gray-900">바뀌어요</b>.
                  불러올까요?
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => { setStep({ kind: 'main' }); setError(''); }}
                    className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-bold text-sm hover:bg-gray-200"
                  >
                    취소
                  </button>
                  <button
                    onClick={() => handleConfirm(step.records)}
                    className="flex-1 py-2.5 rounded-xl bg-black text-white font-bold text-sm"
                  >
                    불러오기
                  </button>
                </div>
              </>
            )}

            {step.kind === 'done' && (
              <div className="text-center py-4">
                <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-green-500 text-white flex items-center justify-center">
                  <Check className="w-6 h-6" />
                </div>
                <p className="text-lg font-black text-gray-900 mb-1">{step.count}권의 기록을 불러왔어요</p>
                <p className="text-sm text-gray-500 mb-6">이제 이 브라우저에서 이어서 체크하면 돼요.</p>
                <button onClick={onClose} className="w-full py-2.5 rounded-xl bg-black text-white font-bold text-sm">
                  확인
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
