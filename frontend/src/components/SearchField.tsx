import { useRef } from "react";
import { Search, X } from "lucide-react";

type SearchFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
};

export function SearchField({ label, placeholder, value, onChange }: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="control-search search-field">
    <Search size={16} aria-hidden="true" />
    <input ref={input} type="search" aria-label={label} placeholder={placeholder}
      value={value} onChange={event => onChange(event.target.value)} />
    {value && <button type="button" className="icon-quiet" aria-label={`Clear ${label.toLowerCase()}`}
      onClick={() => { onChange(""); input.current?.focus(); }}>
      <X size={15} aria-hidden="true" />
    </button>}
  </div>;
}
