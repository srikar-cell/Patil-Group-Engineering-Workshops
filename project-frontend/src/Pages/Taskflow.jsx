import React, { useState, useEffect, useRef } from "react";
import "./taskflow.css";

const API_BASE_URL = (process.env.REACT_APP_API_URL || "http://localhost:8000/api").replace(/\/+$/, "");
const API_ORIGIN = API_BASE_URL.replace(/\/api$/, "");
const API_URL = `${API_BASE_URL}/tasks`;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/jpg", "image/png"];

function resolveDocumentUrl(fileUrl) {
    if (!fileUrl) return "";
    if (/^(https?:|data:|blob:)/i.test(fileUrl)) return fileUrl;
    return `${API_ORIGIN}${fileUrl.startsWith("/") ? "" : "/"}${fileUrl}`;
}

function formatDateDisplay(dateStr, fallback = "N/A") {
    if (!dateStr) return fallback;
    const dateOnlyMatch = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dateObj = dateOnlyMatch
        ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
        : new Date(dateStr);

    if (Number.isNaN(dateObj.getTime())) return String(dateStr);
    return dateObj.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}

function formatFileSize(bytes) {
    if (bytes === null || bytes === undefined) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateAndReadDocument(fileList, onSuccess, onError) {
    if (!fileList || fileList.length === 0) {
        onSuccess(null);
        return;
    }

    if (fileList.length > 1) {
        onError("Please upload only one document.");
        return;
    }

    const file = fileList[0];
    const lowerName = file.name.toLowerCase();
    const hasValidExt = /\.(jpe?g|png)$/i.test(lowerName);
    const hasValidMime = ALLOWED_MIME_TYPES.includes(file.type.toLowerCase());

    if (!hasValidMime && !hasValidExt) {
        onError("Only JPG and PNG files are allowed.");
        return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
        onError("File size must be 5 MB or less.");
        return;
    }

    const resolvedType = hasValidMime
        ? (file.type.toLowerCase() === "image/jpg" ? "image/jpeg" : file.type.toLowerCase())
        : (lowerName.endsWith(".png") ? "image/png" : "image/jpeg");

    const reader = new FileReader();
    reader.onload = () => {
        onSuccess({
            name: file.name,
            type: resolvedType,
            size: file.size,
            dataUrl: reader.result,
            previewUrl: reader.result,
            isExisting: false,
        });
    };
    reader.onerror = () => {
        onError("Failed to read the selected document.");
    };
    reader.readAsDataURL(file);
}

function Taskflow() {
    const [tasks, setTasks] = useState([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(false);
    const [apiError, setApiError] = useState("");

    // Add Task Modal state
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [addTitle, setAddTitle] = useState("");
    const [addProject, setAddProject] = useState("");
    const [addAssignee, setAddAssignee] = useState("");
    const [addDueDate, setAddDueDate] = useState("");
    const [addDoc, setAddDoc] = useState(null);
    const [addFileError, setAddFileError] = useState("");
    const [addFormError, setAddFormError] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const addFileInputRef = useRef(null);

    // View & Edit Task Modal state
    const [selectedId, setSelectedId] = useState(null);
    const [isEditing, setIsEditing] = useState(false);
    const [editTitle, setEditTitle] = useState("");
    const [editProject, setEditProject] = useState("");
    const [editAssignee, setEditAssignee] = useState("");
    const [editDueDate, setEditDueDate] = useState("");
    const [editCompleted, setEditCompleted] = useState(false);
    const [editDoc, setEditDoc] = useState(null);
    const [editFileError, setEditFileError] = useState("");
    const [editFormError, setEditFormError] = useState("");
    const [isUpdating, setIsUpdating] = useState(false);
    const editFileInputRef = useRef(null);

    // 1. GET tasks
    const fetchTasks = async (searchQuery = "") => {
        setLoading(true);
        setApiError("");
        try {
            const url = searchQuery
                ? `${API_URL}?search=${encodeURIComponent(searchQuery)}`
                : API_URL;

            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`Failed to load tasks (${response.status})`);
            }
            const data = await response.json();
            setTasks(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error("Error fetching tasks:", error);
            setApiError("Unable to load tasks. Please make sure the backend server is running.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchTasks();
    }, []);

    const handleSearch = (e) => {
        const query = e.target.value;
        setSearch(query);
        fetchTasks(query);
    };

    // Add Task Modal handlers
    const resetAddForm = () => {
        setAddTitle("");
        setAddProject("");
        setAddAssignee("");
        setAddDueDate("");
        setAddDoc(null);
        setAddFileError("");
        setAddFormError("");
        if (addFileInputRef.current) {
            addFileInputRef.current.value = "";
        }
    };

    const openAddModal = () => {
        resetAddForm();
        setIsAddOpen(true);
    };

    const closeAddModal = () => {
        if (isSubmitting) return;
        setIsAddOpen(false);
        resetAddForm();
    };

    const handleAddFileChange = (e) => {
        setAddFileError("");
        const files = e.target.files;
        validateAndReadDocument(
            files,
            (doc) => setAddDoc(doc),
            (errMsg) => {
                setAddFileError(errMsg);
                setAddDoc(null);
                e.target.value = "";
            }
        );
    };

    const removeAddFile = () => {
        setAddDoc(null);
        setAddFileError("");
        if (addFileInputRef.current) {
            addFileInputRef.current.value = "";
        }
    };

    // 2. POST new task
    const handleCreateTask = async (e) => {
        e.preventDefault();
        setAddFormError("");

        if (!addTitle.trim()) {
            setAddFormError("Task name is required.");
            return;
        }

        if (addFileError) {
            setAddFormError(addFileError);
            return;
        }

        const payload = {
            title: addTitle.trim(),
            project: addProject.trim(),
            assignee: addAssignee.trim(),
            dueDate: addDueDate.trim(),
        };

        if (addDoc) {
            payload.document = {
                name: addDoc.name,
                type: addDoc.type,
                size: addDoc.size,
                dataUrl: addDoc.dataUrl,
            };
        }

        setIsSubmitting(true);
        try {
            const response = await fetch(API_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                setAddFormError(errData.error || "Failed to create task.");
                return;
            }

            const createdTask = await response.json();
            setTasks((prevTasks) => [...prevTasks, createdTask]);
            setIsAddOpen(false);
            resetAddForm();
        } catch (error) {
            console.error("Error adding task:", error);
            setAddFormError("Network error while creating task.");
        } finally {
            setIsSubmitting(false);
        }
    };

    // View / Edit Task Modal handlers
    const openTaskModal = (task) => {
        setSelectedId(task.id);
        setIsEditing(false);
        setEditFileError("");
        setEditFormError("");
    };

    const closeTaskModal = () => {
        if (isUpdating) return;
        setSelectedId(null);
        setIsEditing(false);
        setEditFileError("");
        setEditFormError("");
    };

    const enterEditMode = (task) => {
        setEditTitle(task.title || "");
        setEditProject(task.project || "");
        setEditAssignee(task.assignee || "");
        setEditDueDate(task.dueDate || "");
        setEditCompleted(Boolean(task.completed));
        setEditDoc(
            task.fileUrl
                ? {
                    name: task.fileName || "Document",
                    type: task.fileType || "",
                    size: task.fileSize,
                    previewUrl: resolveDocumentUrl(task.fileUrl),
                    isExisting: true,
                }
                : null
        );
        setEditFileError("");
        setEditFormError("");
        setIsEditing(true);
    };

    const handleEditFileChange = (e) => {
        setEditFileError("");
        const files = e.target.files;
        validateAndReadDocument(
            files,
            (doc) => setEditDoc(doc),
            (errMsg) => {
                setEditFileError(errMsg);
                e.target.value = "";
            }
        );
    };

    const removeEditFile = () => {
        setEditDoc(null);
        setEditFileError("");
        if (editFileInputRef.current) {
            editFileInputRef.current.value = "";
        }
    };

    // 3. PUT (Update task details)
    const handleUpdateTask = async (e) => {
        e.preventDefault();
        if (!selectedTask) return;
        setEditFormError("");

        if (!editTitle.trim()) {
            setEditFormError("Task name is required.");
            return;
        }

        if (editFileError) {
            setEditFormError(editFileError);
            return;
        }

        const payload = {
            title: editTitle.trim(),
            completed: editCompleted,
            project: editProject.trim(),
            assignee: editAssignee.trim(),
            dueDate: editDueDate.trim(),
        };

        if (editDoc && !editDoc.isExisting && editDoc.dataUrl) {
            payload.document = {
                name: editDoc.name,
                type: editDoc.type,
                size: editDoc.size,
                dataUrl: editDoc.dataUrl,
            };
        } else if (!editDoc && selectedTask.fileUrl) {
            payload.removeDocument = true;
        }

        setIsUpdating(true);
        try {
            const response = await fetch(`${API_URL}/${selectedTask.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                setEditFormError(errData.error || "Failed to update task.");
                return;
            }

            const updatedTask = await response.json();
            setTasks((prevTasks) =>
                prevTasks.map((t) => (t.id === selectedTask.id ? updatedTask : t))
            );
            setIsEditing(false);
        } catch (error) {
            console.error("Error updating task:", error);
            setEditFormError("Network error while updating task.");
        } finally {
            setIsUpdating(false);
        }
    };

    // 4. PUT toggle completed
    const toggleCompleted = async (task) => {
        try {
            const response = await fetch(`${API_URL}/${task.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ completed: !task.completed }),
            });

            if (response.ok) {
                const updatedTask = await response.json();
                setTasks((prevTasks) =>
                    prevTasks.map((t) => (t.id === task.id ? updatedTask : t))
                );
            }
        } catch (error) {
            console.error("Error toggling task completion:", error);
        }
    };

    // 5. DELETE task
    const deleteTask = async (id) => {
        try {
            const response = await fetch(`${API_URL}/${id}`, {
                method: "DELETE",
            });

            if (response.ok) {
                setTasks((prevTasks) => prevTasks.filter((t) => t.id !== id));
                if (selectedId === id) {
                    setSelectedId(null);
                    setIsEditing(false);
                }
            }
        } catch (error) {
            console.error("Error deleting task:", error);
        }
    };

    const selectedTask = tasks.find((t) => t.id === selectedId);

    return (
        <div>
            <header className="header">
                <h1>TaskFlow</h1>
            </header>

            <div className="card">
                <div className="list-header">
                    <h2>List View</h2>
                    <button
                        type="button"
                        className="add-btn"
                        onClick={openAddModal}
                    >
                        Add
                    </button>
                </div>

                <input
                    className="text-box"
                    type="text"
                    placeholder="Search tasks..."
                    value={search}
                    onChange={handleSearch}
                />

                {apiError && <p className="error-text">{apiError}</p>}
                {loading && <p className="status-text">Loading tasks...</p>}

                {!loading && tasks.length === 0 && !apiError && (
                    <p className="status-text">No tasks found.</p>
                )}

                {tasks.map((task) => (
                    <div
                        className={`task ${selectedId === task.id ? "task-selected" : ""}`}
                        key={task.id}
                        onClick={() => openTaskModal(task)}
                    >
                        <div className="task-main">
                            <input
                                type="checkbox"
                                checked={Boolean(task.completed)}
                                onChange={() => toggleCompleted(task)}
                                onClick={(e) => e.stopPropagation()}
                                aria-label={`Mark ${task.title} as ${task.completed ? "pending" : "completed"}`}
                            />
                            <span className={task.completed ? "title done" : "title"}>
                                {task.title}
                            </span>
                            {(task.project || task.assignee || task.dueDate) && (
                                <span className="task-meta">
                                    {[
                                        task.project,
                                        task.assignee,
                                        task.dueDate ? formatDateDisplay(task.dueDate) : null,
                                    ]
                                        .filter(Boolean)
                                        .join(" • ")}
                                </span>
                            )}
                        </div>
                        <div
                            className="task-buttons"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={() => deleteTask(task.id)}
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            {/* ADD TASK MODAL */}
            {isAddOpen && (
                <div
                    className="modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="add-task-title"
                    onClick={closeAddModal}
                >
                    <div
                        className="modal-content"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="modal-header">
                            <h2 id="add-task-title">Add Task</h2>
                            <button
                                type="button"
                                className="modal-close-btn"
                                onClick={closeAddModal}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleCreateTask} className="modal-form">
                            {addFormError && <p className="error-text">{addFormError}</p>}

                            <div className="form-group">
                                <label htmlFor="add-task-name">Task Name</label>
                                <input
                                    id="add-task-name"
                                    className="text-box"
                                    type="text"
                                    placeholder="Enter task name..."
                                    value={addTitle}
                                    onChange={(e) => setAddTitle(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="add-project">Project</label>
                                <input
                                    id="add-project"
                                    className="text-box"
                                    type="text"
                                    placeholder="Enter project..."
                                    value={addProject}
                                    onChange={(e) => setAddProject(e.target.value)}
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="add-assignee">Assignee</label>
                                <input
                                    id="add-assignee"
                                    className="text-box"
                                    type="text"
                                    placeholder="Enter assignee..."
                                    value={addAssignee}
                                    onChange={(e) => setAddAssignee(e.target.value)}
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="add-due-date">Due Date</label>
                                <input
                                    id="add-due-date"
                                    className="text-box"
                                    type="date"
                                    value={addDueDate}
                                    onChange={(e) => setAddDueDate(e.target.value)}
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="add-document">
                                    Upload Document (JPG, PNG - max 5 MB)
                                </label>
                                <input
                                    id="add-document"
                                    ref={addFileInputRef}
                                    className="file-input"
                                    type="file"
                                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                                    onChange={handleAddFileChange}
                                />
                                {addFileError && <p className="error-text">{addFileError}</p>}

                                {addDoc && (
                                    <div className="file-preview-box">
                                        {addDoc.previewUrl && (
                                            <img
                                                src={addDoc.previewUrl}
                                                alt={addDoc.name}
                                                className="file-thumb"
                                            />
                                        )}
                                        <div className="file-preview-info">
                                            <span className="file-preview-name">{addDoc.name}</span>
                                            <span className="file-preview-size">
                                                {formatFileSize(addDoc.size)}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            className="remove-file-btn"
                                            onClick={removeAddFile}
                                        >
                                            Remove
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="modal-actions">
                                <button
                                    type="button"
                                    className="cancel-btn"
                                    onClick={closeAddModal}
                                    disabled={isSubmitting}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="add-btn"
                                    disabled={isSubmitting}
                                >
                                    {isSubmitting ? "Submitting..." : "Submit"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* TASK DETAIL & EDIT MODAL */}
            {selectedTask && (
                <div
                    className="modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="task-detail-title"
                    onClick={closeTaskModal}
                >
                    <div
                        className="modal-content modal-content-wide"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="modal-header">
                            <h2 id="task-detail-title">
                                {isEditing ? "Edit Task" : "Task Details"}
                            </h2>
                            <button
                                type="button"
                                className="modal-close-btn"
                                onClick={closeTaskModal}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        {!isEditing ? (
                            <div>
                                <div className="detail-grid">
                                    <div>
                                        <p className="label">Task Name</p>
                                        <p className="value">{selectedTask.title}</p>
                                    </div>
                                    <div>
                                        <p className="label">Status</p>
                                        <p className="value">
                                            {selectedTask.completed ? "Completed" : "Pending"}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="label">Project</p>
                                        <p className="value">{selectedTask.project || "N/A"}</p>
                                    </div>
                                    <div>
                                        <p className="label">Assignee</p>
                                        <p className="value">{selectedTask.assignee || "N/A"}</p>
                                    </div>
                                    <div>
                                        <p className="label">Due Date</p>
                                        <p className="value">
                                            {formatDateDisplay(selectedTask.dueDate)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="label">Created</p>
                                        <p className="value">
                                            {formatDateDisplay(selectedTask.createdAt)}
                                        </p>
                                    </div>
                                </div>

                                <div className="detail-file-section">
                                    <p className="label">Uploaded Document</p>
                                    {selectedTask.fileUrl ? (
                                        <div className="detail-file-card">
                                            <div className="detail-file-meta">
                                                <span>{selectedTask.fileName || "Document"}</span>
                                                {selectedTask.fileSize ? (
                                                    <span className="file-preview-size">
                                                        ({formatFileSize(selectedTask.fileSize)})
                                                    </span>
                                                ) : null}
                                                <a
                                                    href={resolveDocumentUrl(selectedTask.fileUrl)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="file-open-link"
                                                >
                                                    Open full image
                                                </a>
                                            </div>
                                            <img
                                                src={resolveDocumentUrl(selectedTask.fileUrl)}
                                                alt={selectedTask.fileName || selectedTask.title}
                                                className="detail-file-image"
                                            />
                                        </div>
                                    ) : (
                                        <p className="value">No document uploaded</p>
                                    )}
                                </div>

                                <div className="modal-actions detail-modal-actions">
                                    <button
                                        type="button"
                                        className="cancel-btn"
                                        onClick={() => toggleCompleted(selectedTask)}
                                    >
                                        {selectedTask.completed ? "Mark as Pending" : "Mark as Completed"}
                                    </button>
                                    <button
                                        type="button"
                                        className="danger-btn"
                                        onClick={() => deleteTask(selectedTask.id)}
                                    >
                                        Delete
                                    </button>
                                    <button
                                        type="button"
                                        className="add-btn"
                                        onClick={() => enterEditMode(selectedTask)}
                                    >
                                        Edit
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <form onSubmit={handleUpdateTask} className="modal-form">
                                {editFormError && <p className="error-text">{editFormError}</p>}

                                <div className="form-group">
                                    <label htmlFor="edit-task-name">Task Name</label>
                                    <input
                                        id="edit-task-name"
                                        className="text-box"
                                        type="text"
                                        value={editTitle}
                                        onChange={(e) => setEditTitle(e.target.value)}
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="edit-project">Project</label>
                                    <input
                                        id="edit-project"
                                        className="text-box"
                                        type="text"
                                        value={editProject}
                                        onChange={(e) => setEditProject(e.target.value)}
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="edit-assignee">Assignee</label>
                                    <input
                                        id="edit-assignee"
                                        className="text-box"
                                        type="text"
                                        value={editAssignee}
                                        onChange={(e) => setEditAssignee(e.target.value)}
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="edit-due-date">Due Date</label>
                                    <input
                                        id="edit-due-date"
                                        className="text-box"
                                        type="date"
                                        value={editDueDate}
                                        onChange={(e) => setEditDueDate(e.target.value)}
                                    />
                                </div>

                                <div className="form-group checkbox-group">
                                    <label htmlFor="edit-completed" className="checkbox-label">
                                        <input
                                            id="edit-completed"
                                            type="checkbox"
                                            checked={editCompleted}
                                            onChange={(e) => setEditCompleted(e.target.checked)}
                                        />
                                        Completed
                                    </label>
                                </div>

                                <div className="form-group">
                                    <label htmlFor="edit-document">
                                        Upload / Replace Document (JPG, PNG - max 5 MB)
                                    </label>
                                    <input
                                        id="edit-document"
                                        ref={editFileInputRef}
                                        className="file-input"
                                        type="file"
                                        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                                        onChange={handleEditFileChange}
                                    />
                                    {editFileError && <p className="error-text">{editFileError}</p>}

                                    {editDoc && (
                                        <div className="file-preview-box">
                                            {editDoc.previewUrl && (
                                                <img
                                                    src={editDoc.previewUrl}
                                                    alt={editDoc.name}
                                                    className="file-thumb"
                                                />
                                            )}
                                            <div className="file-preview-info">
                                                <span className="file-preview-name">{editDoc.name}</span>
                                                <span className="file-preview-size">
                                                    {formatFileSize(editDoc.size)}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                className="remove-file-btn"
                                                onClick={removeEditFile}
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    )}
                                </div>

                                <div className="modal-actions">
                                    <button
                                        type="button"
                                        className="cancel-btn"
                                        onClick={() => setIsEditing(false)}
                                        disabled={isUpdating}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="add-btn"
                                        disabled={isUpdating}
                                    >
                                        {isUpdating ? "Saving..." : "Save Changes"}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default Taskflow;
