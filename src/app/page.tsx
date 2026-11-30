"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { AnimatePresence, useReducedMotion } from "framer-motion";
import { ArrowRight, ArrowUpRight, BookOpen, FileText, Globe, GraduationCap, Library, Mail, MapPin, Search } from "lucide-react";
import { SiteNav } from "@/components/SiteNav";
import { useProfileSettings } from "@/components/providers";
import Preloader from "@/components/ui/preloader";

const sources = [
  { title: "Student policies", note: "Academic rules, fees and student conduct", group: "Academics", icon: FileText, url: "https://snu.edu.in/home/mandatory-disclosure/student-policies/" },
  { title: "ECE prospectus", note: "Curriculum for the 2025–2029 cohort · PDF", group: "Academics", icon: GraduationCap, url: "https://snu.edu.in/site/assets/files/21692/prospectus_ece_ug_2025_2029.pdf" },
  { title: "Undergraduate admissions", note: "Entry routes, applications and financial aid", group: "Admissions", icon: Library, url: "https://snuadmissions.com/" },
  { title: "Admissions brochure", note: "Undergraduate programs for 2026–27 · PDF", group: "Admissions", icon: BookOpen, url: "https://snu.edu.in/site/assets/files/24802/shivnadaruniversity_delhincr_ugbrochure_26_27.pdf" },
  { title: "Student life", note: "University facilities and campus contacts", group: "Campus", icon: MapPin, url: "https://snu.edu.in/student-life/" },
  { title: "RSLookup documents", note: "Student-maintained resource directory", group: "Campus", icon: Globe, url: "https://rslookup.abs.moe/documents" },
];

export default function Lander() {
  const [filter, setFilter] = useState("All");
  const [intro, setIntro] = useState(false);
  const { settings } = useProfileSettings();
  const reducedMotion = useReducedMotion();
  useEffect(() => { setIntro(Boolean(settings?.preloader && !reducedMotion)); }, [settings?.preloader, reducedMotion]);
  return (
    <div className="min-h-screen bg-[#141611] text-[#f5f1e7]">
      <AnimatePresence>{intro && <Preloader onComplete={() => setIntro(false)} />}</AnimatePresence>
      <SiteNav />
      <main className="mx-auto max-w-6xl px-5 pb-16 pt-28 sm:px-8 sm:pt-36 lg:pb-24">
        <section className="campus-enter grid items-center gap-9 border-b border-white/15 pb-12 lg:grid-cols-[1.45fr_1fr] lg:gap-16 lg:pb-16">
          <div>
            <p className="mb-5 flex items-center gap-2 text-sm text-[#efc373]"><MapPin size={16} aria-hidden="true" /> Shiv Nadar University · Delhi NCR</p>
            <h1 className="max-w-xl font-serif text-5xl font-normal leading-[1.03] tracking-tight sm:text-7xl">What would you like to know about SNU?</h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-[#bdc0b6]">Ask about courses, campus life or university rules. Follow the sources behind each answer.</p>
            <form action="/chat" method="get" role="search" className="mt-7 flex items-center gap-3 rounded-2xl border border-white/25 bg-[#22251f] p-2 pl-4 focus-within:border-[#efc373]">
              <Search size={19} aria-hidden="true" className="shrink-0 text-[#c6c9bf]" />
              <input type="text" name="q" maxLength={1500} aria-label="Your campus question" placeholder="Ask a campus question…" className="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none placeholder:text-[#a4aa9b]" />
              <button aria-label="Open question in chat" className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#efc373] text-[#242018] hover:bg-[#ffdc99]"><ArrowRight size={19} /></button>
            </form>
          </div>
          <a href="https://snu.edu.in/site/assets/files/16490/student_handbook_5_8_2025.pdf" className="campus-cover group relative flex min-h-64 flex-col justify-between overflow-hidden rounded-sm border-l-[10px] border-[#bda473] bg-[#eee7d5] px-7 py-7 text-[#233324] shadow-lg sm:px-10 lg:min-h-80">
            <span className="flex items-center justify-between text-sm"><BookOpen size={25} aria-hidden="true" /> Academic year 2025–26</span>
            <span className="my-8 max-w-xs font-serif text-5xl leading-none tracking-tight">Student<br />Handbook</span>
            <span className="flex items-center justify-between border-t border-[#233324]/30 pt-3 text-sm font-semibold">Open the university PDF <ArrowUpRight className="campus-arrow size-5" aria-hidden="true" /></span>
          </a>
        </section>
        <section id="features" aria-labelledby="source-heading" className="scroll-mt-24 pt-10">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 id="source-heading" className="font-serif text-4xl tracking-tight">Campus sources</h2>
            <div role="group" aria-label="Filter campus sources" className="flex flex-wrap gap-1">
              {["All", "Academics", "Admissions", "Campus"].map(group => <button key={group} type="button" aria-pressed={filter === group} onClick={() => setFilter(group)} className="rounded-full px-3 py-2 text-sm text-[#c8cbbf] hover:bg-white/10 aria-pressed:bg-[#e2e6d7] aria-pressed:text-[#1d251d]">{group}</button>)}
            </div>
          </div>
          <ul className="mt-6 grid gap-x-8 sm:grid-cols-2">
            {sources.filter(source => filter === "All" || source.group === filter).map(({ title, note, icon: Icon, url }) => (
              <li key={url} className="campus-enter border-t border-white/15">
                <a href={url} className="group flex items-center gap-4 py-5 focus-visible:outline-amber-300">
                  <Icon className="size-5 shrink-0 text-[#efc373]" strokeWidth={1.6} aria-hidden="true" />
                  <span className="min-w-0 flex-1"><strong className="block font-medium">{title}</strong><span className="mt-1 block text-sm text-[#afb5a8]">{note}</span></span>
                  <ArrowUpRight className="campus-arrow size-4 text-[#afb5a8]" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="py-20 md:py-28 px-6 border-t border-white/5 bg-black/30 backdrop-blur-md relative overflow-hidden">
          {/* Glow */}
          <div className="absolute top-[-100px] left-1/2 -translate-x-1/2 w-[500px] h-[250px] rounded-full bg-amber-500/5 blur-[80px] pointer-events-none" />

          <div className="mx-auto max-w-5xl px-6 flex flex-col items-center">
            {/* Logo / Brand */}
            <Link
              href="/"
              aria-label="SNUGPT Home"
              className="flex items-center gap-3 group cursor-pointer mb-8"
            >
              <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-white/10 shadow-lg group-hover:scale-105 transition-transform duration-300">
                <Image src="/avatar.svg" alt="SNUGPT" width={32} height={32} className="object-cover" />
                <div className="absolute inset-0 bg-indigo-500/10 mix-blend-overlay" />
              </div>
              <div className="flex flex-col -space-y-1 text-left">
                <span className="text-sm font-black tracking-tighter uppercase leading-tight text-white">SNUGPT</span>
                <span className="text-[7px] font-bold text-indigo-400/60 tracking-[0.3em] uppercase">Delhi NCR</span>
              </div>
            </Link>

            {/* Navigation links */}
            <div className="my-6 flex flex-wrap justify-center gap-x-8 gap-y-4 text-xs font-semibold uppercase tracking-widest text-white/40">
              {[
                { title: 'Features', href: '#features' },
                { title: 'About SNUGPT', href: '/about' },
                { title: 'Privacy Policy', href: '/privacy-policy' },
                { title: 'Terms of Service', href: '/terms-of-service' },
                { title: 'Apache License', href: '/license' }
              ].map((link, index) => (
                <Link
                  key={index}
                  href={link.href}
                  className="hover:text-amber-400 block duration-200 transition-colors"
                >
                  <span>{link.title}</span>
                </Link>
              ))}
            </div>

            {/* Social Icons with custom styling */}
            <div className="my-8 flex flex-wrap justify-center gap-6 text-sm">
              {/* GitHub */}
              <Link
                href="https://github.com/rishabhh0001"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub Profile"
                className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center text-white/30 hover:text-white hover:border-white/20 hover:bg-white/[0.05] transition-all hover:scale-110 active:scale-95 duration-300 shadow-lg"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                  <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                </svg>
              </Link>

              {/* LinkedIn */}
              <Link
                href="https://www.linkedin.com/in/rishabhh0001/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="LinkedIn Profile"
                className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center text-white/30 hover:text-indigo-400 hover:border-indigo-500/20 hover:bg-indigo-500/5 transition-all hover:scale-110 active:scale-95 duration-300 shadow-lg"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                  <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.779-1.75-1.75s.784-1.75 1.75-1.75 1.75.779 1.75 1.75-.784 1.75-1.75 1.75zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                </svg>
              </Link>

              {/* Portfolio / Globe */}
              <Link
                href="https://rishabhj.in"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Personal Portfolio"
                className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center text-white/30 hover:text-amber-400 hover:border-amber-500/20 hover:bg-amber-500/5 transition-all hover:scale-110 active:scale-95 duration-300 shadow-lg"
              >
                <Globe className="w-5 h-5" />
              </Link>

              {/* Email */}
              <Link
                href="mailto:help@rishabhj.in"
                aria-label="Send Email"
                className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center text-white/30 hover:text-emerald-400 hover:border-emerald-500/20 hover:bg-emerald-500/5 transition-all hover:scale-110 active:scale-95 duration-300 shadow-lg"
              >
                <Mail className="w-5 h-5" />
              </Link>
            </div>

            {/* Legal / Credits */}
            <div className="flex flex-col items-center gap-2 mt-4 text-center">
              <span className="text-[10px] uppercase tracking-[0.2em] text-white/20 font-bold">
                © {new Date().getFullYear()} SNUGPT ● Maintained by Rishabh Joshi
              </span>
              <span className="text-[8px] font-mono tracking-widest text-white/10 uppercase">
                BUILD_ID: V1.2.1 &bull; Delhi-NCR
              </span>
            </div>
          </div>
        </footer>
    </div>
  );
}
