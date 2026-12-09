from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Client, Project, ProjectBudget

User = get_user_model()


class ProjectArchiveAndDeleteTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user('admin', 'a@test.com', 'x', role='admin')
        self.pm    = User.objects.create_user('pm', 'pm@test.com', 'x', role='project_manager')
        self.team  = User.objects.create_user('team', 't@test.com', 'x', role='team_member')
        client = Client.objects.create(name='Cliente')
        self.project = Project.objects.create(name='Obra A', slug='obra-a', client=client)
        self.other   = Project.objects.create(name='Obra B', slug='obra-b', client=client)
        self.api = APIClient()

    def _as(self, user):
        self.api.force_authenticate(user)
        return self.api

    # ── Archivar ──────────────────────────────────────────────────────────────

    def test_pm_can_archive_and_restore(self):
        res = self._as(self.pm).post(f'/api/projects/{self.project.pk}/archive/', {'archived': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['is_archived'])
        self.project.refresh_from_db()
        self.assertTrue(self.project.is_archived)
        self.assertIsNotNone(self.project.archived_at)

        res = self._as(self.pm).post(f'/api/projects/{self.project.pk}/archive/', {'archived': False}, format='json')
        self.assertEqual(res.status_code, 200)
        self.project.refresh_from_db()
        self.assertFalse(self.project.is_archived)
        self.assertIsNone(self.project.archived_at)

    def test_team_member_cannot_archive(self):
        res = self._as(self.team).post(f'/api/projects/{self.project.pk}/archive/', {'archived': True}, format='json')
        self.assertEqual(res.status_code, 403)

    def test_archived_must_be_boolean(self):
        res = self._as(self.admin).post(f'/api/projects/{self.project.pk}/archive/', {'archived': 'yes'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_patch_cannot_set_is_archived(self):
        self._as(self.admin).patch(f'/api/projects/{self.project.pk}/', {'is_archived': True}, format='json')
        self.project.refresh_from_db()
        self.assertFalse(self.project.is_archived)

    def test_list_filter_by_is_archived(self):
        self.project.is_archived = True
        self.project.save()
        api = self._as(self.admin)

        names = lambda qs: {p['name'] for p in api.get(f'/api/projects/{qs}').data['results']}
        self.assertEqual(names('?is_archived=false'), {'Obra B'})
        self.assertEqual(names('?is_archived=true'), {'Obra A'})
        self.assertEqual(names(''), {'Obra A', 'Obra B'})

    # ── Eliminar ──────────────────────────────────────────────────────────────

    def test_only_admin_can_delete(self):
        res = self._as(self.pm).delete(f'/api/projects/{self.project.pk}/')
        self.assertEqual(res.status_code, 403)
        self.assertTrue(Project.objects.filter(pk=self.project.pk).exists())

    def test_admin_deletes_project_without_records(self):
        res = self._as(self.admin).delete(f'/api/projects/{self.project.pk}/')
        self.assertEqual(res.status_code, 204)
        self.assertFalse(Project.objects.filter(pk=self.project.pk).exists())

    def test_delete_blocked_returns_409_with_blockers(self):
        ProjectBudget.objects.create(project=self.project, version_type='original')
        res = self._as(self.admin).delete(f'/api/projects/{self.project.pk}/')
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data['blockers'], {'Presupuestos': 1})
        self.assertTrue(Project.objects.filter(pk=self.project.pk).exists())
