// Sidebar layout, responsive behavior and scroll affordances.
export function createSidebarController({ $, window, safeStore, readStore, writeStore, refreshLayout }) {
    const app = $('app');
    const scrollContainer = $('sidebarScrollContainer');
    const content = $('sidebarContent');
    const isMobile = () => window.matchMedia('(max-width:760px)').matches;

    function updateScrollShadows() {
        if (!scrollContainer || !content) return;
        const atTop = content.scrollTop <= 1;
        const atBottom = content.scrollTop + content.clientHeight >= content.scrollHeight - 1;
        scrollContainer.classList.toggle('has-scroll-top', !atTop);
        scrollContainer.classList.toggle('has-scroll-bottom', !atBottom);
    }

    function closeMobile() {
        app.classList.remove('mobile-sidebar-open');
    }

    function toggle() {
        if (isMobile()) app.classList.toggle('mobile-sidebar-open');
        else {
            app.classList.toggle('sidebar-collapsed');
            writeStore(safeStore('localStorage'), 'pw.sidebarCollapsed', app.classList.contains('sidebar-collapsed'));
        }
        refreshLayout();
    }

    function attach() {
        content.addEventListener('scroll', updateScrollShadows, { passive: true });
        window.addEventListener('resize', updateScrollShadows);
        if ('ResizeObserver' in window) {
            const observer = new ResizeObserver(updateScrollShadows);
            observer.observe(scrollContainer);
            observer.observe(content);
        }
        if ('MutationObserver' in window) {
            const observer = new MutationObserver(updateScrollShadows);
            observer.observe(content, { childList: true, subtree: true, characterData: true });
        }
        requestAnimationFrame(updateScrollShadows);

        if (readStore(safeStore('localStorage'), 'pw.sidebarCollapsed') === 'true' && !isMobile()) {
            app.classList.add('sidebar-collapsed');
        }
        $('sidebarToggle').addEventListener('click', () => {
            if (isMobile()) closeMobile();
            else toggle();
            refreshLayout();
        });
        $('sidebarOpen').addEventListener('click', toggle);
        $('sidebarMobileToggle').addEventListener('click', toggle);
        $('sidebarBackdrop').addEventListener('click', () => { closeMobile(); refreshLayout(); });
        window.addEventListener('resize', () => {
            if (!isMobile()) closeMobile();
            refreshLayout();
        });
    }

    return { attach, updateScrollShadows, closeMobile, toggle, isMobile };
}
