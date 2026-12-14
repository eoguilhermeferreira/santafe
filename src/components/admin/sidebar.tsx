"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Tags,
  GalleryHorizontal,
  ClipboardList,
  Star,
  Users,
  LogOut,
  Menu,
} from "lucide-react";

import { signOut } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { storeConfig } from "@/config/store";

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/produtos", label: "Produtos", icon: Package },
  { href: "/admin/categorias", label: "Categorias", icon: Tags },
  { href: "/admin/banners", label: "Banners", icon: GalleryHorizontal },
  { href: "/admin/pedidos", label: "Pedidos", icon: ClipboardList },
  { href: "/admin/avaliacoes", label: "Avaliações", icon: Star },
  { href: "/admin/clientes", label: "Clientes", icon: Users },
];

function isActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
}

/** Logo + links + "Sair". Usado fixo no computador e dentro da gaveta no celular. */
function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <>
      <div className="border-b border-border p-4">
        <Image
          src="/logo-santa-fe.png"
          alt={storeConfig.name}
          width={700}
          height={680}
          className="h-11 w-auto"
        />
        <p className="mt-1 text-xs text-muted-foreground">Painel administrativo</p>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive(pathname, item.href)
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground/80 hover:bg-secondary"
              )}
            >
              <Icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <form action={signOut} className="border-t border-border p-3">
        <button
          type="submit"
          className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-destructive"
        >
          <LogOut className="size-4" /> Sair
        </button>
      </form>
    </>
  );
}

/** Computador (a partir de 1024px): menu lateral fixo. */
export function AdminSidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r border-border bg-card lg:flex">
      <SidebarBody />
    </aside>
  );
}

/** Celular e tablet: barra no topo com botão que abre o menu numa gaveta. */
export function AdminMobileBar() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const current = NAV_ITEMS.find((item) => isActive(pathname, item.href));

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-card px-3 lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Abrir menu" className="size-11">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent
          side="left"
          className="flex w-72 max-w-[85vw] flex-col gap-0 overflow-y-auto p-0 sm:max-w-72"
        >
          <SheetTitle className="sr-only">Menu do painel</SheetTitle>
          <SheetDescription className="sr-only">Navegação do painel administrativo</SheetDescription>
          <SidebarBody onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <Image
        src="/logo-santa-fe.png"
        alt={storeConfig.name}
        width={700}
        height={680}
        className="h-9 w-auto"
      />
      <span className="truncate font-display text-base font-semibold">
        {current?.label ?? "Painel"}
      </span>
    </header>
  );
}
