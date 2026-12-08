import React, { useEffect, useState } from 'react';

const slides = [
  {
    key: 'available',
    name: 'Available',
    status: 'AVAILABLE',
    actions: ['Meeting schedule', 'Quick book'],
    gradient: 'from-[#30D158] to-[#0C3E1E]',
    meetingLabel: 'Next Meeting:',
    meetingTitle: 'Product Planning',
    meetingTime: '10:30 AM - 11:00 AM',
    person: 'Jordan Lee'
  },
  {
    key: 'starting-soon',
    name: 'Starting soon',
    status: 'STARTING SOON',
    countdownLabel: 'Next meeting will start in',
    countdown: ['04', '12'],
    countdownUnits: ['Minutes', 'Seconds'],
    gradient: 'from-[#FFD60A] to-[#3D2800]',
    meetingLabel: 'Next Meeting:',
    meetingTitle: 'Weekly Sync & Alignment',
    meetingTime: '10:30 AM - 11:00 AM',
    person: 'Sarah Jenkins'
  },
  {
    key: 'in-use',
    name: 'In use',
    status: 'IN USE',
    countdownLabel: 'Meeting will end in',
    countdown: ['00', '18'],
    countdownUnits: ['Hours', 'Minutes'],
    gradient: 'from-[#FF3B30] to-[#5E0B08]',
    meetingLabel: 'Current Meeting:',
    meetingTitle: 'Design Review & Retro',
    meetingTime: '10:00 AM - 10:30 AM',
    person: 'Alex Rivera'
  },
  {
    key: 'break',
    name: 'Break',
    status: 'BREAK',
    countdownLabel: 'Break ends when meeting ends in',
    countdown: ['00', '14'],
    countdownUnits: ['Hours', 'Minutes'],
    gradient: 'from-[#007AFF] to-[#002D6C]',
    meetingLabel: 'Current Meeting:',
    meetingTitle: 'Scheduled Team Coffee Break',
    meetingTime: '10:00 AM - 10:30 AM',
    person: 'Operations Team'
  },
  {
    key: 'extend',
    name: 'Extend meeting',
    status: 'EXTEND MEETING',
    extended: true
  }
];

function MeetingPreview({ slide }) {
  return (
    <div className="mt-8 w-full rounded-3xl border border-white/20 bg-white/10 p-5 text-left shadow-2xl backdrop-blur-xl sm:p-7 [@media(max-height:700px)]:mt-3 [@media(max-height:700px)]:p-4">
      <p className="text-xs font-semibold uppercase tracking-widest text-white/55">{slide.meetingLabel}</p>
      <p className="mt-2 truncate text-xl font-bold text-white sm:text-2xl [@media(max-height:700px)]:mt-1">{slide.meetingTitle}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/80 sm:text-base [@media(max-height:700px)]:mt-1">
        <span>{slide.meetingTime}</span>
        <span>{slide.person}</span>
      </div>
    </div>
  );
}

function StatusPreview({ slide }) {
  return (
    <div className={`flex min-h-0 flex-1 flex-col items-center justify-center rounded-[2rem] bg-gradient-to-br ${slide.gradient} p-6 text-center shadow-2xl sm:p-10 [@media(max-height:700px)]:justify-evenly [@media(max-height:700px)]:p-4`}>
      <h2 className={`font-black leading-none tracking-tight text-white ${slide.key === 'starting-soon' ? 'text-5xl sm:text-7xl' : 'text-6xl sm:text-8xl'} [@media(max-height:700px)]:text-5xl`}>
        {slide.status}
      </h2>
      {slide.countdown && (
        <div className="mt-7 [@media(max-height:700px)]:mt-2">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-white/60 sm:text-sm [@media(max-height:700px)]:mb-1">{slide.countdownLabel}</p>
          <div className="flex items-start gap-4 text-white">
            {slide.countdown.map((value, index) => (
              <React.Fragment key={slide.countdownUnits[index]}>
                {index > 0 && <span className="pt-1 text-4xl font-light text-white/35 sm:text-6xl [@media(max-height:700px)]:text-4xl">:</span>}
                <span className="flex flex-col">
                  <span className={`text-5xl font-black tabular-nums sm:text-7xl [@media(max-height:700px)]:text-5xl ${slide.key === 'starting-soon' && index === 1 ? 'text-amber-300' : ''}`}>{value}</span>
                  <span className="mt-1 text-[10px] uppercase tracking-widest text-white/55">{slide.countdownUnits[index]}</span>
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
      {slide.key === 'available' && (
        <p className="mt-5 text-lg font-light text-white/80 [@media(max-height:700px)]:mt-2">Until 10:30 AM</p>
      )}
      <MeetingPreview slide={slide} />
      <div className="mt-5 flex w-full flex-wrap justify-between gap-3 [@media(max-height:700px)]:mt-2">
        {(slide.key === 'available'
          ? ['Meeting schedule', 'Quick book']
          : slide.key === 'in-use'
            ? ['End meeting early']
            : slide.key === 'break'
              ? ['End meeting early', 'Resume meeting']
              : []).map(action => (
          <span key={action} className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-medium text-white/90 [@media(max-height:700px)]:py-2">{action}</span>
        ))}
      </div>
    </div>
  );
}

function ExtendPreview() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center rounded-[2rem] bg-[#C2C2C2] p-5 text-slate-900 shadow-2xl sm:p-10 [@media(max-height:700px)]:p-3">
      <div className="min-h-0 rounded-3xl bg-white p-6 text-center shadow-xl sm:p-10 [@media(max-height:700px)]:p-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-slate-400">Add time</p>
        <div className="my-4 flex items-center justify-center gap-4 text-7xl font-bold tracking-tighter tabular-nums sm:gap-6 sm:text-9xl [@media(max-height:700px)]:my-2 [@media(max-height:700px)]:text-6xl">
          <span>00</span><span className="text-slate-300">:</span><span>30</span>
        </div>
        <div className="flex justify-center gap-16 text-sm font-medium text-slate-500">
          <span>Hours</span><span>Minutes</span>
        </div>
        <div className="mt-8 rounded-2xl bg-slate-50 p-4 [@media(max-height:700px)]:mt-2 [@media(max-height:700px)]:p-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">New meeting end time</p>
          <p className="mt-1 text-2xl font-semibold">11:30 AM</p>
        </div>
        <div className="mt-5 flex justify-center gap-3 [@media(max-height:700px)]:mt-2">
          <span className="rounded-xl bg-slate-100 px-5 py-3 text-sm font-semibold text-slate-600">Cancel</span>
          <span className="rounded-xl bg-[#007AFF] px-5 py-3 text-sm font-semibold text-white">Confirm extension</span>
        </div>
      </div>
    </div>
  );
}

export default function PresentationMode() {
  const [activeIndex, setActiveIndex] = useState(0);
  const slide = slides[activeIndex];

  const showPrevious = () => setActiveIndex(index => (index - 1 + slides.length) % slides.length);
  const showNext = () => setActiveIndex(index => (index + 1) % slides.length);

  useEffect(() => {
    const handleKeyDown = event => {
      if (event.key === 'ArrowLeft') showPrevious();
      if (event.key === 'ArrowRight' || event.key === ' ') {
        event.preventDefault();
        showNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <main className="h-[100dvh] overflow-hidden bg-slate-950 px-4 py-5 text-white sm:px-8 sm:py-7 lg:px-12">
      <div className="mx-auto flex h-full min-h-0 max-w-[1500px] flex-col">
        <header className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.25em] text-sky-300">Room booking</p>
            <h1 className="mt-1 text-xl font-semibold sm:text-2xl">Presentation mode</h1>
          </div>
          <a href="/" className="rounded-xl border border-white/15 px-4 py-2 text-sm text-white/70 transition hover:bg-white/10 hover:text-white">
            Exit presentation
          </a>
        </header>

        <div className="mt-6 flex min-h-0 flex-1 items-center justify-center pb-20 [@media(max-height:700px)]:mt-3 [@media(max-height:700px)]:pb-16">
          <section aria-label={`${slide.name} preview`} className="flex h-full max-h-[calc(100dvh-10.5rem)] w-full max-w-6xl flex-col overflow-hidden">
            <div className="mb-3 shrink-0 text-xs font-semibold uppercase tracking-widest text-white/45">
              Gee Room <span className="mx-2 text-white/20">•</span> 8 people
            </div>
            {slide.extended ? <ExtendPreview /> : <StatusPreview slide={slide} />}
          </section>
        </div>

        <nav
          aria-label="Presentation modes"
          className="fixed bottom-4 left-1/2 z-50 w-[calc(100%-2rem)] max-w-max -translate-x-1/2 rounded-full border border-white/10 bg-slate-900/85 p-2 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex gap-1 overflow-x-auto">
            {slides.map((item, index) => (
              <button
                key={item.key}
                type="button"
                aria-label={`Show ${item.name}`}
                aria-current={index === activeIndex ? 'step' : undefined}
                onClick={() => setActiveIndex(index)}
                className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                  index === activeIndex
                    ? 'bg-sky-300 text-slate-950'
                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className={`flex size-6 items-center justify-center rounded-full text-[10px] ${
                  index === activeIndex ? 'bg-slate-950/10' : 'bg-white/10'
                }`}>
                  {index + 1}
                </span>
                {item.name}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </main>
  );
}
