import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CaseStudy } from "@/components/case-study/CaseStudy";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { architectureProjects, projectBySlug } from "@/content/architecture-projects";

/* A house's story, reached through its opening in the homepage's Architecture chapter. */
type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return architectureProjects.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = projectBySlug(slug);
  if (!p) return {};
  return {
    title: `${p.name} — Architecture · FAI STUDIO`,
    description: p.hook,
    // Placeholder houses are kept out of search until the studio's own replace them.
    ...(p.placeholder ? { robots: { index: false, follow: false } } : {}),
  };
}

/* Every house is prerendered from generateStaticParams, so the boundary never shows a fallback; it only
   keeps the route valid where Cache Components asks for params to be read inside one (local development). */
export default function ArchitectureCaseStudy({ params }: Props) {
  return (
    <Suspense>
      <House params={params} />
    </Suspense>
  );
}

async function House({ params }: Props) {
  const { slug } = await params;
  const project = projectBySlug(slug);
  if (!project) notFound();
  const i = architectureProjects.indexOf(project);
  const next = architectureProjects[(i + 1) % architectureProjects.length];
  return (
    <>
      <CaseStudy project={project} next={next} />
      <ScrollChoreography />
      <SmoothScroll enabledByDefault />
    </>
  );
}
