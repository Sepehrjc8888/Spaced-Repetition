const connectButton = document.getElementById("connectGoogleBtn");
const statusMessage = document.getElementById("googleStatus");
const googleListSelect = document.getElementById("googleListSelect");
const sendToGoogle = document.getElementById("sendToGoogle");

function formatReviewTaskTitle(topic, review) {
    return `Review: ${topic.title} (+${review.interval}d)`;
}

// Remember selected list
googleListSelect.addEventListener("change", function () {
    localStorage.setItem("selectedGoogleList", googleListSelect.value);
});

// Restore checkbox
sendToGoogle.checked = localStorage.getItem("sendToGoogle") === "true";

// Remember checkbox
sendToGoogle.addEventListener("change", function () {
    localStorage.setItem("sendToGoogle", sendToGoogle.checked);
});

// Connect to Google Tasks
async function connectGoogleTasks(interactive = false) {
    connectButton.disabled = true;

    try {
        statusMessage.textContent = "Connecting...";

        const result = await chrome.identity.getAuthToken({
            interactive: interactive
        });

        const token = result.token;

        const response = await fetch(
            "https://tasks.googleapis.com/tasks/v1/users/@me/lists",
            {
                headers: {
                    Authorization: "Bearer " + token
                }
            }
        );

        if (!response.ok) {
            throw new Error("API error: " + response.status);
        }

        const data = await response.json();

        googleListSelect.options.length = 1;

        for (const list of data.items || []) {
            const option = document.createElement("option");
            option.value = list.id;
            option.textContent = list.title;
            googleListSelect.appendChild(option);
        }

        // Restore selected list
        const savedListId = localStorage.getItem("selectedGoogleList");
        googleListSelect.value = savedListId || "";

        if (googleListSelect.selectedIndex === -1) {
            googleListSelect.selectedIndex = 0;
        }

        localStorage.setItem("googleConnected", "true");
        statusMessage.textContent = "Connected successfully!";
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "Click Connect Google Tasks to reconnect.";
    } finally {
        connectButton.disabled = false;
    }
}

// Manual connection
connectButton.addEventListener("click", function () {
    connectGoogleTasks(true);
});

// Automatic connection on startup
if (
    localStorage.getItem("googleConnected") === "true" ||
    localStorage.getItem("selectedGoogleList")
) {
    connectGoogleTasks(false);
}

// Push a single review to Google Tasks (used for rolling SM-2 scheduling)
async function createGoogleReviewTask(topic, review, saveState, listId) {
    if (!listId) {
        statusMessage.textContent = "Select a Google Tasks list";
        return false;
    }

    if (review.googleTaskId) {
        return true;
    }

    try {
        statusMessage.textContent = "Creating Google Task...";

        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;
        const taskTitle = formatReviewTaskTitle(topic, review);

        const task = {
            title: taskTitle,
            notes: topic.notes,
            due: review.dueDate + "T00:00:00.000Z"
        };

        const response = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${listId}/tasks`,
            {
                method: "POST",
                headers: {
                    Authorization: "Bearer " + token,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(task)
            }
        );

        if (!response.ok) {
            const errorData = await response.json();
            console.error(errorData);
            throw new Error("API error: " + response.status);
        }

        const createdTask = await response.json();

        review.googleTaskId = createdTask.id;
        review.googleTaskListId = listId;
        review.googleTaskTitle = taskTitle;

        saveState();
        statusMessage.textContent = "Google Task created!";
        return true;
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "Failed to create Google Task.";
        return false;
    }
}

document.getElementById("createListBtn").addEventListener("click", async function () {
    const listname = document.getElementById("listName").value.trim();

    if (listname === "") {
        statusMessage.textContent = "Enter a list name";
        return;
    }

    try {
        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;

        const response = await fetch(
            "https://tasks.googleapis.com/tasks/v1/users/@me/lists",
            {
                method: "POST",
                headers: {
                    Authorization: "Bearer " + token,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ title: listname })
            }
        );

        if (!response.ok) {
            const errorData = await response.json();
            console.error(errorData);
            throw new Error("API error: " + response.status);
        }

        const createdList = await response.json();
        const dropdown = document.getElementById("googleListSelect");
        const option = document.createElement("option");

        option.value = createdList.id;
        option.textContent = createdList.title;
        dropdown.appendChild(option);

        statusMessage.textContent = "List created successfully!";
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "List creation failed";
    }
});

async function syncGoogleReviews(topics, saveState, renderAll) {
    let syncedCount = 0;
    let renamedCount = 0;
    let issues = 0;

    try {
        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;

        for (const topic of topics) {
            const changedTitles = new Set();
            const retrievedTasks = [];
            let allRetrieved = true;

            for (const review of topic.reviews) {
                if (!review.googleTaskId || !review.googleTaskListId) {
                    continue;
                }

                const response = await fetch(
                    `https://tasks.googleapis.com/tasks/v1/lists/${review.googleTaskListId}/tasks/${review.googleTaskId}`,
                    {
                        method: "GET",
                        headers: {
                            Authorization: "Bearer " + token
                        }
                    }
                );

                if (!response.ok) {
                    allRetrieved = false;
                    continue;
                }

                const googleTask = await response.json();

                if (googleTask.deleted) {
                    allRetrieved = false;
                    continue;
                }

                // Synchronize completion; leave review.rating untouched so externally
                // completed tasks appear in the "Needs Rating" tab.
                review.done = googleTask.status === "completed";
                review.completedOn =
                    review.done && googleTask.completed
                        ? googleTask.completed.slice(0, 10)
                        : null;

                // Detect title changes
                const expectedTitle = formatReviewTaskTitle(topic, review);
                const previousTitle = review.googleTaskTitle ?? expectedTitle;

                retrievedTasks.push({
                    review: review,
                    title: googleTask.title
                });

                if (
                    googleTask.title !== previousTitle &&
                    googleTask.title !== expectedTitle
                ) {
                    const newTitle = googleTask.title
                        .replace(/^Review: /, "")
                        .replace(/\s*\(\+\d+d\)$/, "")
                        .trim();

                    changedTitles.add(newTitle);
                }

                syncedCount++;
            }

            // Avoid overwriting conflicting remote edits
            if (!allRetrieved || changedTitles.size > 1 || changedTitles.has("")) {
                issues++;
                continue;
            }

            if (changedTitles.size === 1) {
                const newTitle = [...changedTitles][0];

                if (topic.title !== newTitle) {
                    topic.title = newTitle;
                    renamedCount++;
                }
            }

            // Remember the titles received from Google
            for (const item of retrievedTasks) {
                item.review.googleTaskTitle = item.title;
            }

            const needsUpdate = retrievedTasks.some(
                item => item.title !== formatReviewTaskTitle(topic, item.review)
            );

            if (needsUpdate) {
                saveState();
                const success = await updateGoogleReviewTitles(topic);
                if (!success) issues++;
            }

            saveState();
        }

        renderAll();

        statusMessage.textContent =
            syncedCount + " reviews synchronized, " +
            renamedCount + " topics renamed, " +
            issues + " issues.";
    } catch (error) {
        console.error(error);
        saveState();
        renderAll();
        statusMessage.textContent = "Synchronization failed";
    }
}

async function updateGoogleReviewStatus(review, done) {
    try {
        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;

        const update = {
            status: done ? "completed" : "needsAction",
            completed: done ? new Date().toISOString() : null
        };

        const response = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${review.googleTaskListId}/tasks/${review.googleTaskId}`,
            {
                method: "PATCH",
                headers: {
                    Authorization: "Bearer " + token,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(update)
            }
        );

        if (!response.ok) {
            throw new Error("API error: " + response.status);
        }

        statusMessage.textContent = "Google Task updated!";
        return true;
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "Google Task update failed";
        return false;
    }
}

async function deleteGoogleReviewTasks(topic, saveState) {
    try {
        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;

        for (const review of topic.reviews) {
            if (!review.googleTaskId) continue;

            if (!review.googleTaskListId) {
                throw new Error("Missing Google Tasks list ID");
            }

            const response = await fetch(
                `https://tasks.googleapis.com/tasks/v1/lists/${review.googleTaskListId}/tasks/${review.googleTaskId}`,
                {
                    method: "DELETE",
                    headers: {
                        Authorization: "Bearer " + token
                    }
                }
            );

            if (!response.ok) {
                throw new Error("Deletion failed: " + response.status);
            }

            delete review.googleTaskId;
            delete review.googleTaskListId;
            delete review.googleTaskTitle;

            saveState();
        }

        return true;
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "Google Tasks deletion incomplete";
        return false;
    }
}

async function updateGoogleReviewTitles(topic) {
    let updatedCount = 0;

    const linkedReviews = topic.reviews.filter(
        review => review.googleTaskId && review.googleTaskListId
    );

    if (linkedReviews.length === 0) return true;

    try {
        const result = await chrome.identity.getAuthToken({
            interactive: true
        });

        const token = result.token;

        for (const review of linkedReviews) {
            const task = {
                title: formatReviewTaskTitle(topic, review)
            };

            const response = await fetch(
                `https://tasks.googleapis.com/tasks/v1/lists/${review.googleTaskListId}/tasks/${review.googleTaskId}`,
                {
                    method: "PATCH",
                    headers: {
                        Authorization: "Bearer " + token,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(task)
                }
            );

            if (!response.ok) {
                throw new Error("API error: " + response.status);
            }

            review.googleTaskTitle = task.title;
            updatedCount++;
        }

        statusMessage.textContent = updatedCount + " Google Tasks updated!";
        return true;
    } catch (error) {
        console.error(error);
        statusMessage.textContent =
            "Updated " + updatedCount + " of " + linkedReviews.length + " Google Tasks.";
        return false;
    }
}

document.getElementById("resetGoogleBtn").addEventListener("click", async function () {
    try {
        await chrome.identity.clearAllCachedAuthTokens();

        localStorage.removeItem("googleConnected");
        localStorage.removeItem("selectedGoogleList");
        localStorage.removeItem("sendToGoogle");

        googleListSelect.options.length = 1;
        googleListSelect.selectedIndex = 0;
        sendToGoogle.checked = false;

        statusMessage.textContent = "Connection reset. Connect Google Tasks again.";
    } catch (error) {
        console.error(error);
        statusMessage.textContent = "Failed to reset Google connection.";
    }
});