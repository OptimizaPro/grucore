from django.urls import path
from . import views
from .dashboard_views import DashboardSummaryView

urlpatterns = [
    path('health/', views.health_check, name='health_check'),
    path('dashboard/summary/', DashboardSummaryView.as_view(), name='dashboard-summary'),

    # Company branding
    path('settings/company/',              views.CompanySettingsView.as_view(),                    name='company-settings'),
    path('settings/company/legal/',        views.CompanyLegalView.as_view(),                       name='company-legal'),
    path('settings/company/logo/',         views.upload_company_logo, {'variant': 'dark'},         name='company-logo'),
    path('settings/company/logo-light/',   views.upload_company_logo, {'variant': 'light'},        name='company-logo-light'),
]
