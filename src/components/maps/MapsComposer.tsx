import { Clock, MapPin, Search, MessageCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ShiningText } from "../ui/shining-text";
import { ClyraChatComposerBar } from "../chat/ClyraComposerShell";
import type { ClyraPlace } from "../../../lib/maps/types";
import { prefetchPlaceDetail } from "./placeDetailCache";
import { formatDistance } from "./mapsIcons";
import { Highlight } from "./Highlight";
import "./maps-ui.css";

/** True when the text reads as a request rather than a place name, so it goes to the AI agent. */
export function looksConversational(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.endsWith("?")) return true;
  if (t.split(/\s+/).length >= 5) return true;
  return /\b(best|cheapest|closest|nearest|on the way|along my route|open now|open late|plan|compare|recommend|should i|how (do|long|far)|take me|navigate)\b/.test(t);
}

function recentPlaces(): ClyraPlace[] {
  try {
    const v = JSON.parse(localStorage.getItem("clyra.recentPlaces") || "[]");
    return Array.isArray(v) ? v.slice(0, 5) : [];
  } catch {
    return [];
  }
}

const COMPOSER_EASE = [0.22, 1, 0.36, 1] as const;

interface MapsComposerProps {
  onSubmit: (text: string) => void;
  /** Plain place search: shows a results list instead of starting an AI conversation. */
  onSearch: (text: string) => void;
  onSuggestionPick: (place: ClyraPlace) => void;
  fetchSuggestions: (query: string) => Promise<ClyraPlace[]>;
  thinking: boolean;
  thinkingLabel: string;
  placeholder?: string;
  /** True while the dropdown is showing, so the rest of the map UI can step aside. */
  onOpenChange?: (open: boolean) => void;
}

/** Clyra Maps' floating search/AI bar. Matches Clyra Chat's composer
 * language (rounded pill, white surface, soft shadow, blur-in shimmer while
 * thinking) without depending on the chat-specific ClyraComposerShell, whose
 * state model is tightly coupled to the chat transcript. A single input
 * accepts both plain place lookups and natural-language requests — Clyra
 * decides which on the server, the user never picks a mode. */
export function MapsComposer({ onSubmit, onSearch, onSuggestionPick, fetchSuggestions, thinking, thinkingLabel, placeholder, onOpenChange }: MapsComposerProps) {
  const [value, setValue] = useState("");
  const [suggestions, setSuggestions] = useState<ClyraPlace[]>([]);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const requestRef = useRef(0);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = value.trim();
    if (q.length < 2) {
      requestRef.current += 1;
      if (!q) setSuggestions([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      const id = ++requestRef.current;
      const results = await fetchSuggestions(q);
      // a slower, older reply must never replace a newer one; the previous list stays until the new one is ready
      if (id === requestRef.current) setSuggestions(results.slice(0, 6));
    }, 160);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const submit = (forceAi = false) => {
    const text = value.trim();
    if (!text) return;
    setOpen(false);
    inputRef.current?.blur();
    if (forceAi || looksConversational(text)) onSubmit(text);
    else onSearch(text);
  };
  const recents = value.trim().length < 2 ? recentPlaces() : [];
  /* The dropdown's height follows its content on an ease, so a changing result list glides rather than jumps. */
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [dropHeight, setDropHeight] = useState(0);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setDropHeight(el.offsetHeight));
    ro.observe(el);
    setDropHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, []);
  /* a new set of results fades in over the old instead of replacing it in one frame */
  const listKey = suggestions.map((p) => p.id).join("|") || "none";
  const showDrop = open && !thinking && (suggestions.length > 0 || recents.length > 0 || value.trim().length >= 2);
  useEffect(() => { onOpenChange?.(showDrop); }, [showDrop]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mx-root pointer-events-auto absolute left-4 top-4 z-40 w-[380px] max-w-[calc(100vw-32px)]">
      <ClyraChatComposerBar
        text={value}
        onTextChange={(next) => {
          setValue(next);
          setOpen(true);
        }}
        onSubmit={() => submit(false)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit(event.metaKey || event.ctrlKey);
          }
          if (event.key === "Escape") {
            setOpen(false);
            inputRef.current?.blur();
          }
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder || "Search places or ask Clyra"}
        disabled={thinking}
        textareaRef={inputRef}
        leading={<Search className="h-[17px] w-[17px] shrink-0 text-[#8b9098]" strokeWidth={1.8} />}
        popover={value ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setValue("");
              setSuggestions([]);
              setOpen(false);
            }}
            className="absolute right-[44px] top-1/2 z-10 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      />

      {thinking ? (
        <div className="mt-1 rounded-b-[14px] border-t border-[rgba(16,18,24,.07)] bg-white px-4 py-2 shadow-[0_8px_18px_-14px_rgba(16,18,24,.18)]">
          <ShiningText text={thinkingLabel} className="text-[12.5px]" />
        </div>
      ) : null}

      <div className="mx-drop" data-open={showDrop} style={{ height: showDrop ? dropHeight : 0 }}>
        <div className="mx-drop__inner">
          <div className="mx-drop__body" ref={bodyRef}>
            <div className="mx-drop__list" key={listKey}>
              {recents.length ? <p className="px-4 pb-1 pt-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">Recents</p> : null}
              {recents.map((place) => (
                <button
                  key={`recent-${place.id}`}
                  type="button"
                  onMouseEnter={() => prefetchPlaceDetail(place)}
                  onClick={() => {
                    setOpen(false);
                    onSuggestionPick(place);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-[#f3f4f6]"
                >
                  <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="block min-w-0 flex-1 truncate text-[13px] font-medium text-slate-900">{place.name}</span>
                </button>
              ))}
              {suggestions.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onMouseEnter={() => prefetchPlaceDetail(place)}
                  onClick={() => {
                    setValue(place.name);
                    setOpen(false);
                    setSuggestions([]);
                    inputRef.current?.blur();
                    onSuggestionPick(place);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-[#f3f4f6] active:scale-[0.99]"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-[#0d0d0d]"><Highlight text={place.name ?? ""} query={value} /></span>
                    {place.address || place.locality ? (
                      <span className="block truncate text-[12px] text-[#6b6f76]">
                        <Highlight text={[place.address, place.locality, place.region].filter(Boolean).join(", ")} query={value} />
                      </span>
                    ) : null}
                  </span>
                  {place.distanceMeters != null ? <span className="shrink-0 text-[11.5px] text-slate-400">{formatDistance(place.distanceMeters)}</span> : null}
                </button>
              ))}
              {value.trim().length >= 2 ? (
                <button type="button" onClick={() => submit(true)} className="flex w-full items-center gap-2.5 border-t border-[rgba(16,18,24,.07)] px-4 py-2.5 text-left transition-colors hover:bg-[#f3f4f6]">
                  <MessageCircle className="h-4 w-4 shrink-0 text-[#0066ff]" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-900">Ask Clyra: “{value.trim()}”</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
