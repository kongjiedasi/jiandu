use sqlx::SqlitePool;
use tauri::State;

use crate::models::SearchResult;
use crate::services::search as svc;

#[tauri::command]
pub async fn cmd_search_documents(
    pool: State<'_, SqlitePool>,
    query: String,
) -> Result<Vec<SearchResult>, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    svc::search_documents(&pool, &query)
        .await
        .map_err(|e| e.to_string())
}
