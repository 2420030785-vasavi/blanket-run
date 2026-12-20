"use client";

import { Building2, User } from "lucide-react";
import { UserRole } from "@/lib/types";

const TABS: { id: UserRole; label: string; icon: typeof User }[] = [
  { id: "Volunteer A", label: "Volunteer A", icon: User },
  { id: "Volunteer B", label: "Volunteer B", icon: User },
  { id: "Shelter Admin", label: "Shelters Control", icon: Building2 },
];

export function RoleSwitcher({
  role,
  onChange,
}: {
  role: UserRole;
  onChange: (next: UserRole) => void;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/90 p-1 max-w-full"
      role="tablist"
      aria-label="Workspace switcher"
    >
      {TABS.map(({ id, label, icon: Icon }) => {
        const active = role === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(id)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] sm:gap-1.5 sm:px-3 sm:text-xs font-medium transition-all cursor-pointer ${
              active
                ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
