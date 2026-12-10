import { Flame, Github, Rocket, Smartphone, Sparkles } from 'lucide-react';
import type { BotModeId } from '../types';

interface PinnedBotsBannerProps {
  onOpenRailwayDeployer: () => void;
  onSelectTemplate?: (mode: BotModeId) => void;
}

export function PinnedBotsBanner({ onOpenRailwayDeployer, onSelectTemplate }: PinnedBotsBannerProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-violet-500/35 bg-gradient-to-r from-[#0d091e] via-[#0b1026] to-[#0d091e] p-4 sm:p-5 shadow-2xl shadow-purple-950/25">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-violet-300">
                📌 قالب‌های پین‌شده ربات‌ساز (کاملاً رایگان و بدون سکه با برند خودتان)
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                <Flame className="w-3 h-3" /> ضد‌بن و متصل به گیت‌هاب
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-black text-white">
              ساخت ربات سلف رایگان، ربات پنل‌ساز گیت‌هاب ریلوی و هوش مصنوعی با توکن شخصی شما
            </h3>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              کافی است توکن ربات خودتان را از @BotFather وارد کنید تا هر کدام از این ربات‌ها به صورت مستقل با نام و برند خودتان فعال شود، یا پروژه‌های گیت‌هاب را مستقیماً روی Railway دیپلوی کنید.
            </p>
          </div>

          <a
            href="https://github.com/uxurx7rh7e7xr73uue73e8/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-200 hover:text-white font-bold text-xs transition-colors shrink-0 self-start"
          >
            <Github className="w-4 h-4" />
            <span>مخازن گیت‌هاب شما</span>
          </a>
        </div>

        {/* Colorful Glass Action Buttons for Pinned Creator Bots + Direct Railway Deployer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => onSelectTemplate?.('telegram_self_bot')}
            className="pomp-glass-btn pomp-glass-btn-purple py-2.5 px-3.5 rounded-xl text-xs font-extrabold justify-center gap-2 cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-violet-200" />
            <span>📱 ساخت ربات سلف‌ساز رایگان</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTemplate?.('railway_panel_maker')}
            className="pomp-glass-btn pomp-glass-btn-success py-2.5 px-3.5 rounded-xl text-xs font-extrabold justify-center gap-2 cursor-pointer"
          >
            <Rocket className="w-4 h-4 text-emerald-100" />
            <span>🚀 ساخت ربات پنل‌ساز گیت‌هاب</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTemplate?.('ai_superbot')}
            className="pomp-glass-btn pomp-glass-btn-danger py-2.5 px-3.5 rounded-xl text-xs font-extrabold justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-rose-100" />
            <span>🤖 ساخت ربات هوش مصنوعی</span>
          </button>

          <button
            type="button"
            onClick={onOpenRailwayDeployer}
            className="pomp-glass-btn pomp-glass-btn-cyan py-2.5 px-3.5 rounded-xl text-xs font-extrabold justify-center gap-2 cursor-pointer"
          >
            <Github className="w-4 h-4 text-cyan-100" />
            <span>⚡ دیپلوی مستقیم گیت‌هاب به Railway</span>
          </button>
        </div>
      </div>
    </div>
  );
}
