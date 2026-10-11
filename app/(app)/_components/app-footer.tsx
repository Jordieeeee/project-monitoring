/** Compact attribution shared by Admin and GM screens. */
export function AppFooter() {
    const year = new Date().getFullYear();
    return (
        <footer className="mt-10 border-t bg-muted/25">
            <div className="mx-auto flex max-w-7xl flex-col gap-2 page-gutter py-4 pb-safe text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                <p><span className="num">&copy; {year}</span> Tanauan Water District · Projects &amp; documents</p>
                <p>Internal use · Authorized TWD personnel only</p>
            </div>
        </footer>
    );
}
