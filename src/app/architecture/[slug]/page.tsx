import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CaseStudy } from "@/components/case-study/CaseStudy";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { architectureProjects, projectBySlug } from "@/content/architecture-projects";

/* A house's story, reached through its opening in the homepage's Architecture chapter. */
type Props = { params: Promise<{ slug: string }> };

/* Entered by a document navigation (so the house's opening can carry across), never a client-side one;
   every house is prerendered from generateStaticParams. */
export const instant = false;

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

export default async function ArchitectureCaseStudy({ params }: Props) {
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
