"use client";

import Link from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { buttonStyles, type ButtonSize, type ButtonVariant } from "./Button";

interface ButtonLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
    href: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    leftIcon?: ReactNode;
    rightIcon?: ReactNode;
    fullWidth?: boolean;
}

/** A link that looks like a Button. Addresses outside the app (https:, tel:, mailto:) are plain anchors. */
export function ButtonLink({ href, variant = "primary", size = "md", leftIcon, rightIcon, fullWidth, className, children, ...props }: ButtonLinkProps) {
    const classes = buttonStyles({ variant, size, fullWidth, className });
    const content = <>{leftIcon}{children}{rightIcon}</>;
    if (href.startsWith("/")) return <Link href={href} className={classes} {...props}>{content}</Link>;
    const web = /^https?:/i.test(href);
    return <a href={href} className={classes} {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})} {...props}>{content}</a>;
}

export default ButtonLink;
