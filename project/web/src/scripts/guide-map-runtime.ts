import { $guideProgress, readGuideProgress } from '../lib/guide-progress-store';

type ProgressCheck = { id: string; label: string };

export const startGuideMapRuntime = (): void => {
    const map = document.querySelector<HTMLElement>('.guide-map[data-all-check-ids]');
    if (!map) {
        return;
    }
    const milestones = [...map.querySelectorAll<HTMLElement>('.guide-map-milestone')];
    const cards = [...map.querySelectorAll<HTMLElement>('[data-chapter-card]')];
    const summary = document.querySelector<HTMLElement>('[data-guide-summary]');
    const meter = document.querySelector<HTMLElement>('[data-guide-progress-bar]');
    const resume = document.querySelector<HTMLAnchorElement>('[data-resume-guide]');
    const resumeLabel = resume?.querySelector<HTMLElement>('[data-resume-label]');
    const resumeTitle = document.querySelector<HTMLElement>('[data-resume-title]');
    const resumeLocation = document.querySelector<HTMLElement>('[data-resume-location]');
    const allCheckIds = JSON.parse(map.dataset.allCheckIds ?? '[]') as string[];
    const cardChecks = new Map(cards.map((card) => [card, JSON.parse(card.dataset.checks ?? '[]') as ProgressCheck[]]));

    const render = (): void => {
        const progress = readGuideProgress();
        if (!progress) {
            if (summary) {
                summary.textContent = 'Saved progress could not be read and has not been replaced.';
            }
            return;
        }
        const completed = allCheckIds.filter((id) => progress.completedChecks[id]).length;
        const percent = allCheckIds.length ? completed / allCheckIds.length : 0;
        let completeChapters = 0;
        for (const card of cards) {
            card.removeAttribute('data-resume-target');
            const checks = cardChecks.get(card) ?? [];
            const done = checks.filter((check) => progress.completedChecks[check.id]).length;
            const complete = checks.length > 0 && done === checks.length;
            if (complete) {
                completeChapters++;
            }
            card.dataset.progress = complete ? 'complete' : done > 0 ? 'active' : 'empty';
            const state = card.querySelector<HTMLElement>('[data-chapter-state]');
            if (state) {
                state.textContent = complete ? 'Complete' : done > 0 ? `${done} of ${checks.length}` : '';
            }
            const moon = card.querySelector<SVGElement>('.moon');
            moon?.querySelector('.fill')?.remove();
            if (complete) {
                moon?.insertAdjacentHTML('beforeend', '<circle class="fill" cx="8" cy="8" r="4.6"/>');
            } else if (done > 0) {
                moon?.insertAdjacentHTML('beforeend', '<path class="fill" d="M8 3.4a4.6 4.6 0 0 1 0 9.2Z"/>');
            }
        }
        for (const milestone of milestones) {
            const milestoneCards = [...milestone.querySelectorAll<HTMLElement>('[data-chapter-card]')];
            const milestoneDone = milestoneCards.filter((card) => card.dataset.progress === 'complete').length;
            const milestoneActive = milestoneCards.some((card) => card.dataset.progress === 'active');
            const status = milestone.querySelector<HTMLElement>('[data-milestone-progress]');
            if (status) {
                status.textContent = `${milestoneDone} of ${milestoneCards.length} complete`;
            }
            milestone.dataset.milestoneState =
                milestoneCards.length > 0 && milestoneDone === milestoneCards.length
                    ? 'complete'
                    : milestoneDone > 0 || milestoneActive
                      ? 'active'
                      : 'empty';
        }
        if (summary) {
            summary.textContent = `${completeChapters} of ${cards.length} chapters complete${completed > 0 ? ` · ${Math.round(percent * 100)}% of ready checks` : ''}`;
        }
        if (meter) {
            meter.style.transform = `scaleX(${percent})`;
        }

        const firstIncomplete = cards.find((card) => card.dataset.progress !== 'complete');
        const visited = cards.find((card) => card.dataset.chapterId === progress.lastVisitedChapterId);
        const visitedIndex = visited ? cards.indexOf(visited) : -1;
        const nextAfterVisit =
            visitedIndex >= 0
                ? cards.slice(visitedIndex + 1).find((card) => card.dataset.progress !== 'complete')
                : undefined;
        const resumeCard =
            visited && visited.dataset.progress !== 'complete'
                ? visited
                : (nextAfterVisit ?? firstIncomplete ?? cards.at(-1));
        if (!resumeCard) {
            return;
        }
        resumeCard.dataset.resumeTarget = 'true';
        if (!resume) {
            return;
        }
        const chapterId = resumeCard.dataset.chapterId;
        if (!chapterId) {
            return;
        }
        resume.href = `/guide/${chapterId}/`;
        if (resumeLabel) {
            resumeLabel.textContent = completed === 0 && !visited ? 'Begin with chapter 1' : 'Continue';
        }
        if (resumeTitle) {
            resumeTitle.textContent = resumeCard.dataset.chapterTitle ?? '';
        }
        if (resumeLocation) {
            const milestone = resumeCard.closest('.guide-map-milestone')?.querySelector('h2')?.textContent ?? '';
            resumeLocation.textContent = `Chapter ${cards.indexOf(resumeCard) + 1} · ${milestone}`;
        }
    };

    let unsubscribe = $guideProgress.subscribe(render);
    window.addEventListener('pagehide', () => unsubscribe());
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            unsubscribe = $guideProgress.subscribe(render);
        }
    });
};
