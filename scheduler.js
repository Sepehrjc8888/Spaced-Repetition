const Scheduler = {
  DEFAULT_EASE: 2.5,
  MIN_EASE: 1.3,

  createInitialState() {
    return {
      ease: this.DEFAULT_EASE,
      interval: 1,
      reps: 0
    };
  },

  calculateNextReview(currentState, rating) {
    let { ease, interval, reps } = currentState;

    if (rating === 'hard') {
      interval = Math.max(1, Math.round(interval * 0.5));
      ease = Math.max(this.MIN_EASE, ease - 0.20);
      reps = 0;
    } else if (rating === 'good') {
      if (reps === 0) {
        interval = 3;
      } else if (reps === 1) {
        interval = 6;
      } else {
        interval = Math.round(interval * ease);
      }
      reps += 1;
    } else if (rating === 'easy') {
      if (reps === 0) {
        interval = 5;
      } else {
        interval = Math.round(interval * ease * 1.3);
      }
      ease = ease + 0.15;
      reps += 1;
    } else {
      throw new Error(`Invalid rating: ${rating}`);
    }

    return {
      ease: Number(ease.toFixed(2)),
      interval,
      reps
    };
  },

  previewIntervals(currentState) {
    return {
      hard: this.calculateNextReview(currentState, 'hard').interval,
      good: this.calculateNextReview(currentState, 'good').interval,
      easy: this.calculateNextReview(currentState, 'easy').interval
    };
  }
};