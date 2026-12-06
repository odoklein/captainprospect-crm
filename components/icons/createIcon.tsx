import { createElement, forwardRef, useId } from "react";
import type { ForwardRefExoticComponent, Ref, RefAttributes, SVGProps } from "react";

/**
 * Icon factory for the Kubai Line set (Iconify "kubai-line", MIT, 24 px grid).
 *
 * The props mirror lucide-react so every call site keeps working unchanged:
 * size, color, strokeWidth, absoluteStrokeWidth, className, fill and any SVG attribute.
 * Bodies are normalised at build time (scripts/icons/build-kubai.mjs): the default
 * stroke-width="2" and fill="none" are removed from the inner elements so they inherit
 * the root's strokeWidth and fill, exactly like Lucide icons do.
 */

type ElementAttributes = RefAttributes<SVGSVGElement> & Partial<SVGProps<SVGSVGElement>>;

export interface LucideProps extends ElementAttributes {
    size?: string | number;
    absoluteStrokeWidth?: boolean;
}

export type LucideIcon = ForwardRefExoticComponent<Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>>;

/** Preferred name for new code. Same shape as LucideIcon. */
export type IconType = LucideIcon;
export type IconProps = LucideProps;

const ID_TOKEN = /\{ID(\d+)\}/g;

function hasA11yProp(props: Record<string, unknown>): boolean {
    for (const key in props) {
        if (key.startsWith("aria-") || key === "role" || key === "title") return true;
    }
    return false;
}

function renderIcon(
    body: string,
    slug: string,
    props: Omit<LucideProps, "ref">,
    ref: Ref<SVGSVGElement>,
) {
    const {
        size = 24,
        color = "currentColor",
        strokeWidth = 2,
        absoluteStrokeWidth,
        className,
        children,
        ...rest
    } = props;

    const computedStrokeWidth = absoluteStrokeWidth
        ? (Number(strokeWidth) * 24) / Number(size)
        : strokeWidth;

    return createElement(
        "svg",
        {
            ref,
            xmlns: "http://www.w3.org/2000/svg",
            width: size,
            height: size,
            viewBox: "0 0 24 24",
            fill: "none",
            strokeWidth: computedStrokeWidth,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            // Inner elements draw with stroke="currentColor", so `color` drives them.
            color: color === "currentColor" ? undefined : color,
            className: className ? `kubai kubai-${slug} ${className}` : `kubai kubai-${slug}`,
            ...(!children && !hasA11yProp(rest as Record<string, unknown>) ? { "aria-hidden": "true" } : {}),
            ...rest,
        },
        createElement("g", { dangerouslySetInnerHTML: { __html: body } }),
        children,
    );
}

/**
 * @param displayName the Lucide-compatible export name (for React DevTools)
 * @param slug the Kubai icon name
 * @param body the normalised SVG body; masked icons carry {IDn} tokens that are
 *             replaced per instance so two copies on a page never share an id.
 */
export function createIcon(displayName: string, slug: string, body: string): LucideIcon {
    const masked = body.includes("{ID");

    const Icon = masked
        ? forwardRef<SVGSVGElement, Omit<LucideProps, "ref">>(function KubaiMaskedIcon(props, ref) {
              const uid = "k" + useId().replace(/[^a-zA-Z0-9]/g, "");
              return renderIcon(body.replace(ID_TOKEN, (_, n) => `${uid}-${n}`), slug, props, ref);
          })
        : forwardRef<SVGSVGElement, Omit<LucideProps, "ref">>(function KubaiIcon(props, ref) {
              return renderIcon(body, slug, props, ref);
          });

    Icon.displayName = displayName;
    return Icon;
}
