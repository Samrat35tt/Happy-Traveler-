/**
 * HappyTraveler — Research Operations Service
 * 
 * Manages research queues, verification tasks, conflict investigations, and workload distribution.
 */

import { ResearchTask, EvidenceRecord } from './types';
import { conflictResolutionEngine } from './conflict-resolution';
import { identifyReverificationTasks } from './freshness-engine';

export class ResearchOperationsService {
  private tasks: Map<string, ResearchTask> = new Map();

  public createTask(
    hotelId: string,
    hotelName: string,
    attributeKeys: string[],
    priority: 'HIGH' | 'MEDIUM' | 'LOW' = 'MEDIUM',
    notes?: string
  ): ResearchTask {
    const taskId = `TASK-RES-${hotelId}-${Date.now()}`;
    const task: ResearchTask = {
      taskId,
      hotelId,
      hotelName,
      attributeKeys,
      priority,
      status: 'PENDING',
      notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.tasks.set(taskId, task);
    return task;
  }

  public assignTask(taskId: string, researcherId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    task.assignedTo = researcherId;
    task.status = 'IN_PROGRESS';
    task.updatedAt = new Date().toISOString();
    return true;
  }

  public completeTask(taskId: string, notes?: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    task.status = 'COMPLETED';
    if (notes) task.notes = (task.notes ? task.notes + ' | ' : '') + notes;
    task.updatedAt = new Date().toISOString();
    return true;
  }

  public getPendingTasks(): ResearchTask[] {
    return Array.from(this.tasks.values()).filter(t => t.status === 'PENDING' || t.status === 'IN_PROGRESS');
  }

  /**
   * Syncs reverification tasks for stale/expired records.
   */
  public generateReverificationQueue(records: EvidenceRecord[], hotelNameMap: Record<string, string> = {}): ResearchTask[] {
    const newTasks = identifyReverificationTasks(records, hotelNameMap);
    for (const t of newTasks) {
      if (!this.tasks.has(t.taskId)) {
        this.tasks.set(t.taskId, t);
      }
    }
    return newTasks;
  }

  public clear(): void {
    this.tasks.clear();
  }
}

export const researchOperationsService = new ResearchOperationsService();
